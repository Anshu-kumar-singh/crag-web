import json
import os
import tempfile
from typing import List, Optional

from fastapi import Depends, FastAPI, File, UploadFile, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from starlette.background import BackgroundTask
from pydantic import BaseModel

import auth
import backend  # your existing LangGraph pipeline, unchanged
import db
import store

api = FastAPI(title="CRAG + Self-RAG API")

db.init_db()  # creates chat.db and the tables on first run

api.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Fields from the graph state that are safe/useful to send to the browser
# (Document objects are not JSON serializable, so we skip docs/good_docs/web_docs).
RESULT_FIELDS = [
    "question", "answer", "verdict", "reason", "web_query", "issup",
    "evidence", "retries", "isuse", "use_reason", "rewrite_tries",
    "need_retrieval", "kept_strips",
]


def to_json_result(state: dict) -> dict:
    out = {k: state.get(k) for k in RESULT_FIELDS}
    out["sources"] = [
        {"title": d.metadata.get("title") or f"Page {d.metadata.get('page', 0) + 1}",
         "url": d.metadata.get("url"),
         "snippet": d.page_content[:200]}
        for d in (state.get("web_docs") or [])
    ]
    out["pdf_sources"] = [
        {"source": os.path.basename(str(d.metadata.get("source", ""))),
         "page": d.metadata.get("page")}
        for d in (state.get("good_docs") or [])
    ]
    return out


@api.get("/api/health")
def health():
    return {"ok": True}


# ---------- Auth ----------

class Credentials(BaseModel):
    email: str
    password: str


@api.post("/api/auth/signup")
def signup(body: Credentials):
    email, password = auth.clean_credentials(body.email, body.password)
    user = db.create_user(email, auth.hash_password(password))
    if not user:
        raise HTTPException(409, "An account with this email already exists.")
    return {"token": auth.create_token(user["id"]), "user": user}


@api.post("/api/auth/login")
def login(body: Credentials):
    email = body.email.strip().lower()
    row = db.get_user_by_email(email)
    # same message for unknown email and wrong password, so emails can't be probed
    if not row or not auth.verify_password(body.password, row["password_hash"]):
        raise HTTPException(401, "Wrong email or password.")
    return {"token": auth.create_token(row["id"]), "user": {"id": row["id"], "email": row["email"]}}


@api.get("/api/auth/me")
def me(user=Depends(auth.current_user)):
    return user


@api.post("/api/threads/{thread_id}/upload")
async def upload(thread_id: str, files: List[UploadFile] = File(...), user=Depends(auth.current_user)):
    if not db.get_thread(thread_id, user["id"]):
        raise HTTPException(404, "Thread not found.")
    paths, names = [], []
    try:
        for f in files:
            if not (f.filename or "").lower().endswith(".pdf"):
                raise HTTPException(400, f"{f.filename} is not a PDF")
            with tempfile.NamedTemporaryFile(delete=False, suffix=".pdf") as tmp:
                tmp.write(await f.read())
                paths.append(tmp.name)
            names.append(os.path.basename(f.filename))
        try:
            all_files = store.add_pdfs(thread_id, paths, names)  # indexed + saved to disk
        except ValueError as e:
            raise HTTPException(400, str(e))
        except Exception as e:
            raise HTTPException(500, f"Could not process PDFs: {e}")
    finally:
        for p in paths:
            try:
                os.unlink(p)
            except OSError:
                pass
    return {"files": all_files}


class AskBody(BaseModel):
    query: str
    thread_id: Optional[str] = None


# Human-readable labels for each graph node, shown live in the UI
NODE_LABELS = {
    "decide_retrieval": "Deciding if retrieval is needed",
    "generate_direct": "Answering from general knowledge",
    "retrieve": "Retrieving chunks from your PDFs",
    "eval_each_doc": "Grading each retrieved chunk",
    "rewrite_query": "Rewriting query for web search",
    "web_search": "Searching the web (Tavily)",
    "refine": "Filtering context sentence by sentence",
    "generate": "Generating answer",
    "is_sup": "Checking the answer is grounded (IsSUP)",
    "revise_answer": "Revising answer to quotes only",
    "accept_answer": "Accepting answer",
    "is_use": "Checking the answer is useful (IsUSE)",
}


# Graph nodes whose LLM output is the answer text (streamed word by word)
STREAM_NODES = {"generate", "generate_direct"}

HISTORY_MESSAGES = 6      # last 3 question/answer pairs
HISTORY_CHARS = 600       # cap per message so the prompt stays small


def build_history(thread_id: str) -> str:
    """Recent messages of this thread as plain text (short-term memory)."""
    msgs = db.get_messages(thread_id)[-HISTORY_MESSAGES:]
    lines = []
    for m in msgs:
        who = "User" if m["role"] == "user" else "Assistant"
        lines.append(f"{who}: {m['content'][:HISTORY_CHARS]}")
    return "\n".join(lines)


MEMORY_IN_PROMPT = 20  # newest facts sent to the model


def build_memory(user_id: int) -> str:
    facts = [m["fact"] for m in db.list_memories(user_id)[:MEMORY_IN_PROMPT]]
    return "\n".join(f"- {f}" for f in facts)


def remember(user_id: int, message: str):
    """Runs after the answer is sent: saves new durable facts about the user."""
    known = [m["fact"] for m in db.list_memories(user_id)]
    db.add_memories(user_id, backend.extract_memories(message, known))


def sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


@api.post("/api/ask")
def ask(body: AskBody, user=Depends(auth.current_user)):
    q = body.query.strip()
    if not q:
        raise HTTPException(400, "Empty question.")

    thread_id = body.thread_id
    history = ""
    if thread_id:
        if not db.get_thread(thread_id, user["id"]):
            raise HTTPException(404, "Thread not found.")
        history = build_history(thread_id)  # read BEFORE saving the new question
        if db.count_messages(thread_id) == 0:
            db.rename_thread(thread_id, user["id"], q[:50])  # first question becomes the title
        db.add_message(thread_id, "user", q)

    memory = build_memory(user["id"])

    def stream():
        try:
            # follow-ups like "tell me more about that" become standalone questions
            standalone = backend.condense_question(history, q)
            state = backend.build_initial_state(standalone, history, thread_id or "", memory)
            # stream_mode="updates" yields {node_name: partial_state} after each node
            # "updates" = a node finished; "messages" = the LLM produced another piece of text
            for mode, payload in backend.app.stream(
                state, config={"recursion_limit": 80}, stream_mode=["updates", "messages"]
            ):
                if mode == "updates":
                    for node, delta in payload.items():
                        state.update(delta or {})
                        yield sse("step", {"node": node, "label": NODE_LABELS.get(node, node)})
                else:
                    chunk, meta = payload
                    node = meta.get("langgraph_node")
                    text = chunk.content
                    # only the nodes that write the answer; the grading calls stay hidden
                    if node in STREAM_NODES and isinstance(text, str) and text:
                        yield sse("token", {"node": node, "text": text})
            result = to_json_result(state)
            result["asked"] = q  # what the user actually typed
            if thread_id:
                db.add_message(thread_id, "assistant", result.get("answer") or "", result)
            yield sse("result", result)
        except Exception as e:
            yield sse("error", {"message": str(e)})

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        background=BackgroundTask(remember, user["id"], q),  # runs after the answer is delivered
    )


class CompareBody(BaseModel):
    question: str
    answer: str
    thread_id: Optional[str] = None


@api.post("/api/compare")
def compare(body: CompareBody, user=Depends(auth.current_user)):
    if body.thread_id and not db.get_thread(body.thread_id, user["id"]):
        raise HTTPException(404, "Thread not found.")
    try:
        return backend.compare_node(
            {"question": body.question, "answer": body.answer, "thread_id": body.thread_id or ""}
        )
    except Exception as e:
        raise HTTPException(500, str(e))


# ---------- Threads ----------

class TitleBody(BaseModel):
    title: str


@api.get("/api/threads")
def threads_list(user=Depends(auth.current_user)):
    return db.list_threads(user["id"])


@api.post("/api/threads")
def threads_create(user=Depends(auth.current_user)):
    return db.create_thread(user["id"])


@api.get("/api/threads/{thread_id}")
def threads_get(thread_id: str, user=Depends(auth.current_user)):
    t = db.get_thread(thread_id, user["id"])
    if not t:
        raise HTTPException(404, "Thread not found.")
    return {**t, "messages": db.get_messages(thread_id), "files": store.list_files(thread_id)}


@api.patch("/api/threads/{thread_id}")
def threads_rename(thread_id: str, body: TitleBody, user=Depends(auth.current_user)):
    if not db.get_thread(thread_id, user["id"]):
        raise HTTPException(404, "Thread not found.")
    title = body.title.strip()[:80] or "New chat"
    db.rename_thread(thread_id, user["id"], title)
    return {"id": thread_id, "title": title}


@api.delete("/api/threads/{thread_id}")
def threads_delete(thread_id: str, user=Depends(auth.current_user)):
    if db.get_thread(thread_id, user["id"]):
        db.delete_thread(thread_id, user["id"])
        store.delete(thread_id)  # remove this chat's PDF index from disk too
    return {"ok": True}


# ---------- Long-term memory ----------

class FactBody(BaseModel):
    fact: str


@api.get("/api/memories")
def memories_list(user=Depends(auth.current_user)):
    return db.list_memories(user["id"])


@api.post("/api/memories")
def memories_add(body: FactBody, user=Depends(auth.current_user)):
    if not body.fact.strip():
        raise HTTPException(400, "Write something to remember.")
    if db.add_memories(user["id"], [body.fact]) == 0:
        raise HTTPException(409, "Already saved, or the memory is full (50 facts max).")
    return db.list_memories(user["id"])


@api.delete("/api/memories/{memory_id}")
def memories_delete(memory_id: int, user=Depends(auth.current_user)):
    db.delete_memory(memory_id, user["id"])
    return {"ok": True}


@api.delete("/api/memories")
def memories_clear(user=Depends(auth.current_user)):
    db.clear_memories(user["id"])
    return {"ok": True}