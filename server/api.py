from typing import List
import tempfile

from fastapi import FastAPI, File, UploadFile, HTTPException
from fastapi.middleware.cors import CORSMiddleware

import backend  # your existing pipeline, unchanged

api = FastAPI(title="CRAG + Self-RAG API")

# CORS: lets the React dev server (port 5173) call this server (port 8000)
api.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"], #Allows requests from your React frontend.
    allow_methods=["*"],# Allows all HTTP methods (GET, POST, PUT, DELETE, etc.).
    allow_headers=["*"], # Allows all request headers.
)


@api.get("/api/health")
def health():
    # backend.retriever stays None until PDFs are uploaded
    return {"ok": True, "docs_loaded": backend.retriever is not None}


@api.post("/api/upload")
async def upload(files: List[UploadFile] = File(...)):
    paths, names = [], []
    for f in files:
        if not (f.filename or "").lower().endswith(".pdf"):
            raise HTTPException(400, f"{f.filename} is not a PDF")
        # save each upload to a temp file, because PyPDFLoader needs a file path
        with tempfile.NamedTemporaryFile(delete=False, suffix=".pdf") as tmp:
            tmp.write(await f.read())
            paths.append(tmp.name)
        names.append(f.filename)
    try:
        backend.set_active_vector_store(paths)  # splits, embeds, builds FAISS, deletes temp files
    except Exception as e:
        raise HTTPException(500, f"Could not process PDFs: {e}")
    return {"loaded": len(paths), "files": names}