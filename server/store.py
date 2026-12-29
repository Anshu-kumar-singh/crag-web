"""Per-thread PDF storage: one FAISS index on disk for every chat thread."""
import json
import os
import re
import shutil
import threading
from pathlib import Path

from langchain_community.document_loaders import PyPDFLoader
from langchain_community.vectorstores import FAISS
from langchain_text_splitters import RecursiveCharacterTextSplitter

ROOT = Path(os.getenv("DATA_DIR") or Path(__file__).parent) / "data" / "indexes"
_lock = threading.Lock()
_cache = {}          # thread_id -> FAISS vector store (so we don't reload from disk every question)
EMBEDDINGS = None    # created on first use


def _embeddings():
    global EMBEDDINGS
    if EMBEDDINGS is None:
        from langchain_huggingface import HuggingFaceEmbeddings
        EMBEDDINGS = HuggingFaceEmbeddings(model_name="all-MiniLM-L6-v2")
    return EMBEDDINGS


def _dir(thread_id: str) -> Path:
    if not re.fullmatch(r"[0-9a-f]{32}", thread_id or ""):
        raise ValueError("bad thread id")
    return ROOT / thread_id


def list_files(thread_id: str) -> list:
    f = _dir(thread_id) / "files.json"
    return json.loads(f.read_text()) if f.exists() else []


def _load(thread_id: str):
    if thread_id in _cache:
        return _cache[thread_id]
    d = _dir(thread_id)
    if not (d / "index.faiss").exists():
        return None
    vs = FAISS.load_local(str(d), _embeddings(), allow_dangerous_deserialization=True)  # our own files
    _cache[thread_id] = vs
    return vs


def get_retriever(thread_id):
    """Retriever for this thread's PDFs, or None if the thread has no PDFs."""
    if not thread_id:
        return None
    vs = _load(thread_id)
    return vs.as_retriever(search_type="similarity", search_kwargs={"k": 4}) if vs else None


def add_pdfs(thread_id: str, paths: list, names: list) -> list:
    """Index the PDFs, add them to this thread's index, save to disk. Returns all file names."""
    docs = []
    for p, name in zip(paths, names):
        loaded = PyPDFLoader(p).load()
        for d in loaded:
            d.metadata["source"] = name  # show the real file name, not the temp file name
        docs += loaded

    chunks = RecursiveCharacterTextSplitter(chunk_size=900, chunk_overlap=150).split_documents(docs)
    for c in chunks:
        c.page_content = c.page_content.encode("utf-8", "ignore").decode("utf-8", "ignore")
    chunks = [c for c in chunks if c.page_content.strip()]
    if not chunks:
        raise ValueError("No readable text found in the PDF(s). Scanned PDFs are not supported.")

    with _lock:
        d = _dir(thread_id)
        d.mkdir(parents=True, exist_ok=True)
        vs = _load(thread_id)
        if vs is None:
            vs = FAISS.from_documents(chunks, _embeddings())
        else:
            vs.add_documents(chunks)
        vs.save_local(str(d))
        _cache[thread_id] = vs
        all_names = list_files(thread_id) + [n for n in names if n not in list_files(thread_id)]
        (d / "files.json").write_text(json.dumps(all_names))
    return all_names


def delete(thread_id: str):
    with _lock:
        _cache.pop(thread_id, None)
        shutil.rmtree(_dir(thread_id), ignore_errors=True)