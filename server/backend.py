from typing import List, TypedDict, Literal
from pydantic import BaseModel, Field
import re

from langchain_groq import ChatGroq
from langchain_core.documents import Document
from langchain_core.prompts import ChatPromptTemplate

from langgraph.graph import StateGraph, START, END
from dotenv import load_dotenv

from langchain_community.tools.tavily_search import TavilySearchResults

import store  # per-thread PDF indexes (saved on disk)

load_dotenv()

#---------------------
# Embedding + LLM (shared setup, no vector store until PDFs are loaded)
#---------------------
# (embeddings and the per-thread FAISS indexes now live in store.py)

#---------------------
# loading the model
#---------------------
llm = ChatGroq(model="openai/gpt-oss-120b", temperature=0)


# deciding the uppder limit and lower limit so we can differentiate btw correct and incorrect
UPPER_TH = 0.7
LOWER_TH = 0.3


# State
class State(TypedDict):
    question: str # Stores the user's question (rewritten to be standalone if it was a follow-up)
    thread_id: str # which chat thread this question belongs to (selects its PDFs)
    memory: str # Long-term facts about the user (same in every chat), formatted as text
    history: str # Recent conversation of this thread, formatted as text (short-term memory)

    docs: List[Document] # Stores all documents retrieved from the vector database.
    good_docs: List[Document] # After retrieval, CRAG evaluates every document.

    verdict: str # Stores the final quality judgment.
    reason: str # Stores why the evaluator gave that verdict.

    strips: List[str] # CRAG doesn't immediately use whole documents. (It breaks documents into small sentences or strips.)
    kept_strips: List[str] #Each strip is evaluated individually. (Irrelevant strips are removed.)
    refined_context: str # After selecting useful strips, they are joined together into one context.

    web_query: str # CRAG rewrites the user's question into a better web search query.

    web_docs: List[Document]

    answer: str

    # ---- Self-RAG additions (front gate) ----
    need_retrieval: bool # whether the front gate decided we even need retrieval

    # ---- Self-RAG additions (back-end verification loop) ----
    issup: Literal["fully_supported", "partially_supported", "no_support"] # is the answer grounded in refined_context
    evidence: List[str] # quotes from refined_context backing the answer
    retries: int # how many times revise_answer has run

    isuse: Literal["useful", "not_useful"] # does the answer actually satisfy the question
    use_reason: str # short reason for the isuse verdict
    rewrite_tries: int # how many times we've looped back through rewrite_query on a not_useful verdict

    # ---- Comparison additions (plain RAG vs CRAG+Self-RAG) ----
    rag_answer: str # answer from the plain RAG baseline (no grading/web fallback/self-check)
    better: Literal["rag", "crag_self_rag", "tie"] # which pipeline's answer the evaluator judged better
    comparison_reason: str # short reason for the comparison verdict


# -----------------------------
# PDF loader — Windows-safe via tempfile
# -----------------------------
# -----------------------------
# Initial state builder
# -----------------------------
def build_initial_state(question: str, history: str = "", thread_id: str = "", memory: str = "") -> dict:
    return {
        "question": question,
        "memory": memory,
        "thread_id": thread_id,
        "history": history,
        "docs": [],
        "good_docs": [],
        "verdict": "",
        "reason": "",
        "strips": [],
        "kept_strips": [],
        "refined_context": "",
        "web_query": "",
        "web_docs": [],
        "answer": "",
        # Self-RAG additions
        "need_retrieval": True,
        "issup": "",
        "evidence": [],
        "retries": 0,
        "isuse": "",
        "use_reason": "",
        "rewrite_tries": 0,
    }


# -----------------------------
# Long-term memory: pull durable facts about the user out of what they say
# -----------------------------
class ExtractedFacts(BaseModel):
    facts: List[str] = Field(default_factory=list)

memory_prompt = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            "You maintain a short profile of the user for a chat assistant.\n"
            "From the user's message, extract durable facts the user states about THEMSELVES "
            "(name, role, studies, skills, projects, goals, language, how they like answers formatted).\n"
            "Rules:\n"
            "- Only facts the user explicitly states. Never guess or infer.\n"
            "- Not questions, not facts about the world, not one-off requests, not temporary situations.\n"
            "- NEVER store sensitive data: health, money, passwords, ID numbers, addresses, phone numbers, "
            "or anything about other private people.\n"
            "- Each fact is one short sentence starting with 'User'. Example: 'User is called Anshu.'\n"
            "- Skip facts already known (listed below).\n"
            "- Most messages contain no new fact: return an empty list.\n"
            "Return JSON with a single key: facts (list of strings)."
        ),
        ("human", "Already known:\n{known}\n\nUser message: {message}"),
    ]
)

memory_chain = memory_prompt | llm.with_structured_output(ExtractedFacts, method="json_schema")

# Cheap pre-check: only call the LLM if the message talks about the user (saves daily quota)
_PERSONAL = re.compile(r"\b(i|i'm|im|i am|i've|ive|i'll|my|me|mine|myself|call me|remember)\b", re.I)


def extract_memories(message: str, known: List[str]) -> List[str]:
    if not _PERSONAL.search(message or ""):
        return []
    try:
        out = memory_chain.invoke(
            {"known": "\n".join(f"- {k}" for k in known) or "(nothing yet)", "message": message}
        )
        return [f.strip() for f in out.facts if f and f.strip()][:5]
    except Exception:
        return []  # memory is a bonus: never break the chat because of it


# -----------------------------
# Short-term memory: turn a follow-up into a standalone question
# -----------------------------
class StandaloneQuestion(BaseModel):
    question: str

condense_prompt = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            "Given the conversation so far and the user's latest message, rewrite the latest message "
            "as ONE standalone question that can be understood without the conversation.\n"
            "- Resolve pronouns and references like 'it', 'that', 'he', 'the second one'.\n"
            "- If the latest message is already standalone, return it unchanged.\n"
            "- Do NOT answer it.\n"
            "Return JSON with a single key: question"
        ),
        ("human", "Conversation so far:\n{history}\n\nLatest message: {question}"),
    ]
)

condense_chain = condense_prompt | llm.with_structured_output(StandaloneQuestion, method="json_schema")


def condense_question(history: str, question: str) -> str:
    """No history -> no LLM call. Otherwise one small call to make the question standalone."""
    if not history.strip():
        return question
    try:
        out = condense_chain.invoke({"history": history, "question": question})
        return (out.question or "").strip() or question
    except Exception:
        return question  # never block the answer if this helper fails


# -----------------------------
# Self-RAG front gate: decide if retrieval is needed at all(decied_retrievel)
# -----------------------------
class RetrieveDecision(BaseModel):
    should_retrieve: bool = Field(
        ...,
        description="True if external documents are needed to answer reliably, else False."
    )

decide_retrieval_prompt = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            "You decide whether retrieval from the user's uploaded documents is needed.\n"
            "Return JSON with key: should_retrieve (boolean).\n\n"
            "Guidelines:\n"
            "- should_retrieve=True for any question about a specific person, company, project, resume, document or file, "
            "or anything that could be answered from the uploaded documents.\n"
            "- should_retrieve=True if the question mentions the pdf, document, resume or file.\n"
            "- should_retrieve=False ONLY for purely generic knowledge questions "
            "(e.g. 'what is a neural network') that clearly do not depend on any document.\n"
            "- should_retrieve=False for questions only about the user themselves or this conversation "
            "(e.g. 'what is my name', 'what did I just ask', 'what do you know about me').\n"
            "- If unsure, choose True."
        ),
        ("human", "Question: {question}"),
    ]
)

should_retrieve_llm = llm.with_structured_output(RetrieveDecision, method="json_schema")

# the variable decision is of type RetrieveDecision.
def decide_retrieval(state: State) -> State:# ********** Note this type of invoking .
    decision: RetrieveDecision = should_retrieve_llm.invoke(
        decide_retrieval_prompt.format_messages(question=state["question"])
    )
    return {"need_retrieval": decision.should_retrieve}

# ************note this way of directing .
def route_after_decide(state: State) -> Literal["generate_direct", "retrieve"]: # This function doesn't go anywhere itself. Instead, it tells LangGraph which node to execute next.
    return "retrieve" if state["need_retrieval"] else "generate_direct"


# -----------------------------
# Self-RAG front gate: direct answer, no retrieval needed (generater_dict)
# -----------------------------
direct_generation_prompt = ChatPromptTemplate.from_messages( #**** note this is form_message not prompt_template .
    [
        (
            "system",
            "Answer using only your general knowledge, the user profile and the earlier conversation.\n"
            "If it requires specific source-document info, say:\n"
            "'I don't know based on my general knowledge.'\n\n"
            "User profile:\n{memory}\n\n"
            "Earlier conversation:\n{history}"
        ),
        ("human", "{question}"),
    ]
)

def generate_direct(state: State) -> State:
    out = llm.invoke(direct_generation_prompt.format_messages(
        question=state["question"], history=state.get("history") or "(none)",
        memory=state.get("memory") or "(none)"))
    return {"answer": out.content}

# -----------------------------
# Retrieve as per q
# -----------------------------

def retrieve_node(state: State) -> State:
    q = state["question"]
    r = store.get_retriever(state.get("thread_id"))  # this thread's PDFs (None if it has none)
    return {"docs": r.invoke(q) if r else []}  # no PDFs -> empty -> CRAG falls back to web search

# -----------------------------
# Score-based doc evaluator
# -----------------------------

class ChunkScore(BaseModel):
    index: int    # which chunk this score is for (0-based, as numbered in the prompt)
    score: float  # relevance score in [0.0, 1.0]


class DocEvalBatch(BaseModel): # ONE call scores ALL retrieved chunks (instead of one call per chunk)
    scores: List[ChunkScore]


doc_eval_prompt = ChatPromptTemplate.from_messages(  # Creates a LangChain prompt.
    [
        (
            "system", # System instructions for the LLM.
            "You are a strict retrieval evaluator for RAG.\n"
            "You will be given a question and several numbered retrieved chunks.\n"
            "For EACH chunk return its index and a relevance score in [0.0, 1.0].\n"
            "- 1.0: chunk alone is sufficient to answer fully/mostly\n"
            "- 0.0: chunk is irrelevant\n"
            "Be conservative with high scores.\n"
            "Return one entry per chunk. Output JSON only.",
        ),
        ("human", "Question: {question}\n\nChunks:\n{chunks}"),
    ]
)

doc_eval_chain = doc_eval_prompt | llm.with_structured_output(DocEvalBatch, method="json_schema")


def eval_each_doc_node(state: State) -> State:
    q = state["question"] # get the question
    docs = state["docs"]
    scores: List[float] = [0.0] * len(docs) # one score per chunk (0.0 if the LLM skipped it)

    if docs:
        # number the chunks so the LLM can score them all in a single call
        chunks_text = "\n\n".join(f"[{i}]\n{d.page_content}" for i, d in enumerate(docs))
        out = doc_eval_chain.invoke({"question": q, "chunks": chunks_text})
        for item in out.scores:
            if 0 <= item.index < len(docs):
                scores[item.index] = item.score

    # Store useful documents.(bec we want the value which are greater the lowe threshold)
    good: List[Document] = [d for d, sc in zip(docs, scores) if sc > LOWER_TH]
    #------------X---------------
    # This line we update the state while comparing the result with threshold
    # CORRECT: at least one doc > UPPER_TH
    if any(s > UPPER_TH for s in scores):
        return {
            "good_docs": good,
            "verdict": "CORRECT",
            "reason": f"At least one retrieved chunk scored > {UPPER_TH}.",
        }

    # INCORRECT: all docs < LOWER_TH
    if len(scores) > 0 and all(s < LOWER_TH for s in scores):
        return {
            "good_docs": [],
            "verdict": "INCORRECT",
            "reason": f"All retrieved chunks scored < {LOWER_TH}.",
        }

    # AMBIGUOUS: otherwise
    return {
        "good_docs": good,
        "verdict": "AMBIGUOUS",
        "reason": f"No chunk scored > {UPPER_TH}, but not all were < {LOWER_TH}.",
    }

# -----------------------------
# Sentence-level DECOMPOSER (knowledge_refinement)
# -----------------------------

# this part splits the retrived sentence into parts.
def decompose_to_sentences(text: str) -> List[str]:
    text = re.sub(r"\s+", " ", text).strip()
    sentences = re.split(r"(?<=[.!?])\s+", text)
    return [s.strip() for s in sentences if len(s.strip()) > 20]

# FILTER (LLM judge)
class KeepIndices(BaseModel):
    keep: List[int] # indices of the sentences that help answer the question


filter_prompt = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            "You are a strict relevance filter.\n"
            "You will be given a question and numbered sentences.\n"
            "Return keep = the list of indices of sentences that directly help answer the question.\n"
            "Use ONLY the sentences. Return an empty list if none help. Output JSON only.",
        ),
        ("human", "Question: {question}\n\nSentences:\n{sentences}"),
    ]
)

filter_chain = filter_prompt | llm.with_structured_output(KeepIndices, method="json_schema") # keeps only the useful sentences

FILTER_BATCH = 40 # sentences judged per LLM call


# This node is basically a context cleaner.
# It takes the selected documents, breaks them into sentences, removes irrelevant sentences using an LLM filter, and returns a clean context for answer generation.

def refine(state: State) -> State:
    q = state["question"]

    # Choose which documents to use.
    if state.get("verdict") == "CORRECT":
        docs_to_use = state["good_docs"]   # Use only retrieved docs.
    elif state.get("verdict") == "INCORRECT":
        docs_to_use = state["web_docs"]   # Use only web search results.
    else:  # AMBIGUOUS
        docs_to_use = state["good_docs"] + state["web_docs"] # For AMBIGUOUS, combine both.

    context = "\n\n".join(d.page_content for d in docs_to_use).strip() # Merge all document text into one big string.

    strips = decompose_to_sentences(context)  # Convert the big text into individual sentences.

    kept: List[str] = [] # Create an empty list for useful sentences.
    for start in range(0, len(strips), FILTER_BATCH): # judge sentences in batches, not one by one
        batch = strips[start:start + FILTER_BATCH]
        numbered = "\n".join(f"[{i}] {sent}" for i, sent in enumerate(batch))
        out = filter_chain.invoke({"question": q, "sentences": numbered})
        keep_idx = {i for i in out.keep if 0 <= i < len(batch)}
        kept.extend(sent for i, sent in enumerate(batch) if i in keep_idx) # keeps the original order

    refined_context = "\n".join(kept).strip() # Combine the kept sentences into a final clean context.

    return {
        "strips": strips,
        "kept_strips": kept,
        "refined_context": refined_context,
    }


# -----------------------------
# Query rewrite for web search
# -----------------------------
class WebQuery(BaseModel):
    query: str


rewrite_prompt = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            "Rewrite the user question into a web search query composed of keywords.\n"
            "Rules:\n"
            "- Keep it short (6–14 words).\n"
            "- If the question implies recency (e.g., recent/latest/last week/last month), add a constraint like (last 30 days).\n"
            "- Do NOT answer the question.\n"
            "- Return JSON with a single key: query",
        ),
        ("human", "Question: {question}"),
    ]
)

rewrite_chain = rewrite_prompt | llm.with_structured_output(WebQuery, method="json_schema")


def rewrite_query_node(state: State) -> State: # Creates a LangGraph node.
    out = rewrite_chain.invoke({"question": state["question"]}) # Takes the user's question and sends it to the query-rewriter LLM.
    # ✅ Self-RAG addition: track how many times IsUSE has sent us back here
    return {"web_query": out.query, "rewrite_tries": state.get("rewrite_tries", 0) + 1}


# -----------------------------
# Web search node: uses web_query
# -----------------------------
tavily = TavilySearchResults(max_results=5) # create a tavily search tool

def web_search_node(state: State) -> State:
    
    q = state.get("web_query") or state["question"] # getting the search query (if we got the web querry then q is a web querry else q is the main query )
    results = tavily.invoke({"query": q}) # Send query to Tavily.

    web_docs: List[Document] = [] # Store search results as LangChain Documents.

    for r in results or []: # Loop through every search result.
        title = r.get("title", "") # Extract Title
        url = r.get("url", "")
        content = r.get("content", "") or r.get("snippet", "")  # Take content if available.else use snippet(what is ...)
        text = f"TITLE: {title}\nURL: {url}\nCONTENT:\n{content}" #buliding the text (i guess it mean writing the text in proper way )
        web_docs.append(Document(page_content=text, metadata={"url": url, "title": title})) # Convert search result into a LangChain Document.

    return {"web_docs": web_docs}


# -----------------------------
# Generate
# Everything before this node was preparing clean context.
# Creates the final prompt.
answer_prompt = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            "You are a helpful assistant. Answer ONLY using the provided context.\n"
            "Be concise: give a short direct answer first, then at most 5 short bullet points if needed.\n"
            "Use simple Markdown only: short paragraphs and '-' bullet lists. "
            "Never use tables, HTML tags or <br>.\n"
            "If the context is empty or insufficient, say: 'I don't know.'\n\n"
            "User profile (only to personalise tone and format; never a source of facts):\n{memory}\n\n"
            "Earlier conversation (only to understand what a follow-up refers to; "
            "never use it as a source of facts):\n{history}",
        ),
        ("human", "Question: {question}\n\nContext:\n{context}"),
    ]
)


def generate(state: State) -> State:
    out = (answer_prompt | llm).invoke({
        "question": state["question"],
        "context": state["refined_context"],
        "history": state.get("history") or "(none)",
        "memory": state.get("memory") or "(none)",
    })
    return {"answer": out.content}


# -----------------------------
# Self-RAG back-end check 1: IsSUP (is the answer grounded in refined_context?)( LLM didn't go beyond that context(doesnot halucinate ))
# -----------------------------
class IsSUPDecision(BaseModel):
    issup: Literal["fully_supported", "partially_supported", "no_support"]
    evidence: List[str] = Field(default_factory=list)

issup_prompt = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            "You are verifying whether the ANSWER is supported by the CONTEXT.\n"
            "Return JSON with keys: issup, evidence.\n"
            "issup must be one of: fully_supported, partially_supported, no_support.\n\n"
            "How to decide issup:\n"
            "- fully_supported: every meaningful claim is explicitly supported by CONTEXT.\n"
            "- partially_supported: core facts are supported, but the ANSWER adds interpretation/abstraction not in CONTEXT.\n"
            "- no_support: key claims are not supported by CONTEXT.\n\n"
            "Rules:\n"
            "- Be strict: any unsupported qualitative phrasing -> partially_supported.\n"
            "- Evidence: up to 3 short direct quotes from CONTEXT.\n"
            "- Do not use outside knowledge."
        ),
        (
            "human",
            "Question:\n{question}\n\n"
            "Answer:\n{answer}\n\n"
            "Context:\n{refined_context}\n"
        ),
    ]
)

issup_llm = llm.with_structured_output(IsSUPDecision, method="json_schema")

def is_sup(state: State) -> State:
    decision: IsSUPDecision = issup_llm.invoke(
        issup_prompt.format_messages(
            question=state["question"],
            answer=state.get("answer", ""),
            refined_context=state.get("refined_context", ""),
        )
    )
    return {"issup": decision.issup, "evidence": decision.evidence}


MAX_RETRIES = 3

def route_after_issup(state: State) -> Literal["accept_answer", "revise_answer"]:
    if state.get("issup") == "fully_supported":
        return "accept_answer"
    if state.get("retries", 0) >= MAX_RETRIES:
        return "accept_answer"  # give up revising, let IsUSE have the final say
    return "revise_answer"


# -----------------------------
# Self-RAG back-end check 1b: revise_answer (quote-only rewrite from refined_context)
# -----------------------------
def accept_answer(state: State) -> State:
    return {}  # keep answer as-is

revise_prompt = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            "You are a STRICT reviser.\n\n"
            "FORMAT (quote-only answer):\n"
            "- <direct quote from the CONTEXT>\n"
            "- <direct quote from the CONTEXT>\n\n"
            "Rules:\n"
            "- Use ONLY the CONTEXT.\n"
            "- Do NOT add any new words besides bullet dashes and the quotes themselves.\n"
            "- Do NOT explain anything.\n"
            "- Do NOT say 'context', 'not mentioned', 'does not mention', 'not provided', etc."
        ),
        (
            "human",
            "Question:\n{question}\n\n"
            "Current Answer:\n{answer}\n\n"
            "CONTEXT:\n{refined_context}"
        ),
    ]
)

def revise_answer(state: State) -> State:
    out = llm.invoke(
        revise_prompt.format_messages(
            question=state["question"],
            answer=state.get("answer", ""),
            refined_context=state.get("refined_context", ""),
        )
    )
    return {
        "answer": out.content,
        "retries": state.get("retries", 0) + 1,
    }


# -----------------------------
# Self-RAG back-end check 2: IsUSE (does the answer actually satisfy the question?)
# -----------------------------
class IsUSEDecision(BaseModel):
    isuse: Literal["useful", "not_useful"]
    reason: str = Field(..., description="Short reason in 1 line.")

isuse_prompt = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            "You are judging USEFULNESS of the ANSWER for the QUESTION.\n\n"
            "Return JSON with keys: isuse, reason.\n"
            "isuse must be one of: useful, not_useful.\n\n"
            "Rules:\n"
            "- useful: the answer directly answers the question or gives the requested specific info.\n"
            "- not_useful: the answer is generic, off-topic, or only background without answering.\n"
            "- Do NOT re-check grounding (IsSUP already did that). Only check: 'Did we answer the question?'\n"
            "- Keep reason to 1 short line."
        ),
        ("human", "Question:\n{question}\n\nAnswer:\n{answer}"),
    ]
)

isuse_llm = llm.with_structured_output(IsUSEDecision, method="json_schema")

def is_use(state: State) -> State:
    decision: IsUSEDecision = isuse_llm.invoke(
        isuse_prompt.format_messages(
            question=state["question"],
            answer=state.get("answer", ""),
        )
    )
    return {"isuse": decision.isuse, "use_reason": decision.reason}


MAX_REWRITE_TRIES = 3

def route_after_isuse(state: State) -> Literal["END", "rewrite_query"]:
    # not_useful -> loop back into CRAG's own correction cycle:
    # rewrite_query -> web_search -> refine -> generate
    if state.get("isuse") == "useful":
        return "END"
    if state.get("rewrite_tries", 0) >= MAX_REWRITE_TRIES:
        return "END"  # give up, keep best-effort answer
    return "rewrite_query"


# -----------------------------
# Routing
# CORRECT => refine
# INCORRECT / AMBIGUOUS => rewrite -> web_search -> refine -> generate
# -----------------------------
def route_after_eval(state: State) -> str: # This is the router function. It decides which node runs next.
    if state["verdict"] == "CORRECT":
        return "refine"
    else:
        return "rewrite_query"


# -----------------------------
# Build graph (CRAG core + Self-RAG front gate + back-end verification loop)
# -----------------------------
g = StateGraph(State)

# Self-RAG front gate
g.add_node("decide_retrieval", decide_retrieval)
g.add_node("generate_direct", generate_direct)

# CRAG core (unchanged)
g.add_node("retrieve", retrieve_node)
g.add_node("eval_each_doc", eval_each_doc_node)
g.add_node("rewrite_query", rewrite_query_node)
g.add_node("web_search", web_search_node)
g.add_node("refine", refine)
g.add_node("generate", generate)

# Self-RAG back-end verification loop
g.add_node("is_sup", is_sup)
g.add_node("accept_answer", accept_answer)
g.add_node("revise_answer", revise_answer)
g.add_node("is_use", is_use)

# --------------------
# Front gate edges
# --------------------
g.add_edge(START, "decide_retrieval")

g.add_conditional_edges(
    "decide_retrieval",
    route_after_decide,
    {"generate_direct": "generate_direct", "retrieve": "retrieve"},
)

g.add_edge("generate_direct", END)

# --------------------
# CRAG core edges (unchanged)
# --------------------
g.add_edge("retrieve", "eval_each_doc")

g.add_conditional_edges(
    "eval_each_doc",
    route_after_eval,
    {
        "refine": "refine",
        "rewrite_query": "rewrite_query",
    },
)

g.add_edge("rewrite_query", "web_search")
g.add_edge("web_search", "refine")
g.add_edge("refine", "generate")

# --------------------
# Back-end verification edges
# --------------------
g.add_edge("generate", "is_sup")

g.add_conditional_edges(
    "is_sup",
    route_after_issup,
    {
        "accept_answer": "accept_answer",
        "revise_answer": "revise_answer",
    },
)

g.add_edge("accept_answer", "is_use")
g.add_edge("revise_answer", "is_sup")  # loop back to re-check support

g.add_conditional_edges(
    "is_use",
    route_after_isuse,
    {
        "END": END,
        # not_useful -> back into CRAG's own correction cycle (full re-correction)
        "rewrite_query": "rewrite_query",
    },
)

app = g.compile()


# -----------------------------
# Plain RAG (baseline) — just retrieve + generate, no grading,
# But in the code, all of that (load, split, embedding, retriever) is already done at the top level (shared setup), and plain_rag_answer just reuses that same retriever. There's no separate load/split/embed for plain RAG.
# -----------------------------
def plain_rag_answer(question: str, thread_id: str = "") -> str:
    r = store.get_retriever(thread_id)
    docs = r.invoke(question) if r else []  # plain retrieval, no grading
    context = "\n\n".join(d.page_content for d in docs).strip()
    out = (answer_prompt | llm).invoke({"question": question, "context": context, "history": "(none)", "memory": "(none)"})
    return out.content


# -----------------------------
# Evaluator node — compares plain RAG vs CRAG+Self-RAG answers
# and judges which one is better.
# -----------------------------
class ComparisonResult(BaseModel):
    better: Literal["rag", "crag_self_rag", "tie"]
    reason: str = Field(..., description="Short reason in 1-2 lines.")

comparison_prompt = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            "You are comparing two answers to the same question.\n"
            "Return JSON with keys: better, reason.\n"
            "better must be one of: rag, crag_self_rag, tie.\n\n"
            "Judge on: factual accuracy, groundedness in context, completeness.\n"
            "Keep reason to 1-2 short lines."
        ),
        (
            "human",
            "Question:\n{question}\n\n"
            "Answer A (plain RAG):\n{rag_answer}\n\n"
            "Answer B (CRAG + Self-RAG):\n{crag_self_rag_answer}"
        ),
    ]
)

comparison_llm = llm.with_structured_output(ComparisonResult, method="json_schema")

def compare_node(state: State) -> State:
    rag_answer = plain_rag_answer(state["question"], state.get("thread_id", ""))
    decision: ComparisonResult = comparison_llm.invoke(
        comparison_prompt.format_messages(
            question=state["question"],
            rag_answer=rag_answer,
            crag_self_rag_answer=state.get("answer", ""),
        )
    )
    return {
        "rag_answer": rag_answer,
        "better": decision.better,
        "comparison_reason": decision.reason,
    }