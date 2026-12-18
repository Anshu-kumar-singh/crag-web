import json
import os
import tempfile
from typing import List

from fastapi import FastAPI, File, UploadFile, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

import backend  # your existing pipeline, unchanged

api = FastAPI(title="CRAG + Self-RAG API")

api.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@api.get("/api/health")
def health():
    return {"ok": True, "docs_loaded": backend.retriever is not None}


@api.post("/api/upload")
async def upload(files: List[UploadFile] = File(...)):
    paths, names = [], []
    for f in files:
        if not (f.filename or "").lower().endswith(".pdf"):
            raise HTTPException(400, f"{f.filename} is not a PDF")
        with tempfile.NamedTemporaryFile(delete=False, suffix=".pdf") as tmp:
            tmp.write(await f.read())
            paths.append(tmp.name)
        names.append(f.filename)
    try:
        backend.set_active_vector_store(paths)
    except Exception as e:
        raise HTTPException(500, f"Could not process PDFs: {e}")
    return {"loaded": len(paths), "files": names}


# ---------------- NEW IN STEP 5 ----------------

# State fields that are safe to send to the browser. The Document objects
# (docs, good_docs, web_docs) can't be turned into JSON directly, so we skip them.
RESULT_FIELDS = [
    "question", "answer", "verdict", "reason", "web_query", "issup",
    "evidence", "retries", "isuse", "use_reason", "rewrite_tries",
    "need_retrieval", "kept_strips",
]


def to_json_result(state: dict) -> dict:
    out = {k: state.get(k) for k in RESULT_FIELDS}
    out["sources"] = [
        {"title": d.metadata.get("title"), "url": d.metadata.get("url")}
        for d in (state.get("web_docs") or [])
    ]
    out["pdf_sources"] = [
        {"source": os.path.basename(str(d.metadata.get("source", ""))),
         "page": d.metadata.get("page")}
        for d in (state.get("good_docs") or [])
    ]
    return out


# Readable names for each graph node, shown live in the UI
NODE_LABELS = {
    "decide_retrieval": "Deciding if retrieval is needed",
    "generate_direct": "Answering from general knowledge",
    "retrieve": "Retrieving chunks from your PDFs",
    "eval_each_doc": "Grading each retrieved chunk",
    "rewrite_query": "Rewriting query for web search",
    "web_search": "Searching the web",
    "refine": "Filtering context sentence by sentence",
    "generate": "Generating answer",
    "is_sup": "Checking the answer is grounded (IsSUP)",
    "revise_answer": "Revising answer to quotes only",
    "accept_answer": "Accepting answer",
    "is_use": "Checking the answer is useful (IsUSE)",
}


def sse(event: str, data: dict) -> str:
    # SSE message format: "event: name", "data: json", then a blank line
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


class AskBody(BaseModel):
    query: str


@api.post("/api/ask")
def ask(body: AskBody):
    if backend.retriever is None:
        raise HTTPException(400, "Upload PDFs first.")
    q = body.query.strip()
    if not q:
        raise HTTPException(400, "Empty question.")

    def stream():
        state = backend.build_initial_state(q)
        try:
            for update in backend.app.stream(
                state, config={"recursion_limit": 80}, stream_mode="updates"
            ):
                for node, delta in update.items():
                    state.update(delta or {})  # keep our own copy of the full state
                    yield sse("step", {"node": node, "label": NODE_LABELS.get(node, node)})
            yield sse("result", to_json_result(state))
        except Exception as e:
            yield sse("error", {"message": str(e)})

    return StreamingResponse(stream(), media_type="text/event-stream")

    # ---------------- NEW IN STEP 8 ----------------

class CompareBody(BaseModel):
    question: str
    answer: str  # the CRAG + Self-RAG answer we already have


@api.post("/api/compare")
def compare(body: CompareBody):
    if backend.retriever is None:
        raise HTTPException(400, "Upload PDFs first.")
    try:
        # runs plain RAG, then asks the LLM judge which answer is better
        return backend.compare_node({"question": body.question, "answer": body.answer})
    except Exception as e:
        raise HTTPException(500, str(e))