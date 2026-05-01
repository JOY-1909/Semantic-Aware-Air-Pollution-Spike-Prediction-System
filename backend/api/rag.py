"""
Tiny RAG implementation: embeddings via Ollama (nomic-embed-text) +
in-memory cosine similarity over the curated air-quality knowledge base.

At startup we embed every chunk once and cache to disk. Per query we
embed the question and return the top-K most similar chunks. Simple,
no vector DB, no external dependencies beyond numpy.
"""

import os
import json
import time
from pathlib import Path
from typing import Optional

import numpy as np
import requests

from . import knowledge_base


OLLAMA_URL = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434")
EMBED_MODEL = os.getenv("OLLAMA_EMBED_MODEL", "nomic-embed-text")
CACHE_PATH = Path(__file__).parent / "_kb_embeddings.json"


# ---------------------------------------------------------------------------
# State (filled at startup or on first query)
# ---------------------------------------------------------------------------
_chunks: list[dict] = []
_matrix: Optional[np.ndarray] = None  # shape (n_chunks, dim)
_loaded = False


def _embed_one(text: str, timeout: int = 30) -> Optional[np.ndarray]:
    """Single embedding call to Ollama. Returns None on failure."""
    try:
        r = requests.post(
            f"{OLLAMA_URL}/api/embeddings",
            json={"model": EMBED_MODEL, "prompt": text},
            timeout=timeout,
        )
        if r.status_code != 200:
            return None
        vec = r.json().get("embedding")
        if not vec:
            return None
        return np.array(vec, dtype=np.float32)
    except Exception:
        return None


def _normalize(v: np.ndarray) -> np.ndarray:
    n = np.linalg.norm(v)
    return v / n if n > 0 else v


def init_index(force_rebuild: bool = False) -> bool:
    """Load or build the embedding matrix. Idempotent. Returns True if ready."""
    global _chunks, _matrix, _loaded

    if _loaded and not force_rebuild:
        return True

    _chunks = knowledge_base.get_chunks()

    # Try cached embeddings first
    if not force_rebuild and CACHE_PATH.exists():
        try:
            cache = json.loads(CACHE_PATH.read_text())
            if cache.get("count") == len(_chunks) and cache.get("model") == EMBED_MODEL:
                _matrix = np.array(cache["matrix"], dtype=np.float32)
                _loaded = True
                print(f"[RAG] Loaded cached embeddings: {_matrix.shape}")
                return True
        except Exception as e:
            print(f"[RAG] Cache load failed, rebuilding: {e}")

    # Build fresh
    print(f"[RAG] Building embeddings for {len(_chunks)} chunks...")
    started = time.time()
    corpus = knowledge_base.get_corpus_text()
    vecs = []
    for i, text in enumerate(corpus):
        v = _embed_one(text)
        if v is None:
            print(f"[RAG] embed failed for chunk {i} ({_chunks[i]['id']}); skipping")
            return False
        vecs.append(_normalize(v))

    _matrix = np.vstack(vecs)
    _loaded = True
    print(f"[RAG] Indexed {_matrix.shape[0]} chunks (dim={_matrix.shape[1]}) in {time.time() - started:.1f}s")

    # Persist to disk so subsequent backend starts are instant
    try:
        CACHE_PATH.write_text(json.dumps({
            "model": EMBED_MODEL,
            "count": len(_chunks),
            "matrix": _matrix.tolist(),
        }))
    except Exception as e:
        print(f"[RAG] Failed to cache embeddings: {e}")

    return True


def retrieve(query: str, k: int = 3, min_score: float = 0.45) -> list[dict]:
    """Return the top-K knowledge chunks most relevant to `query`.

    Each result: {id, title, content, source, tags, score}.
    Returns empty list if RAG isn't initialised or all scores fall below
    `min_score`.
    """
    if not _loaded:
        if not init_index():
            return []
    if _matrix is None or len(_chunks) == 0:
        return []

    qv = _embed_one(query)
    if qv is None:
        return []
    qv = _normalize(qv)
    sims = _matrix @ qv  # cosine sim because both are unit-normalized

    top_idx = np.argsort(-sims)[:k]
    out = []
    for idx in top_idx:
        score = float(sims[idx])
        if score < min_score:
            break
        c = _chunks[idx]
        out.append({
            "id": c["id"],
            "title": c["title"],
            "content": c["content"],
            "source": c["source"],
            "tags": c.get("tags", []),
            "score": round(score, 3),
        })
    return out


def status() -> dict:
    return {
        "loaded": _loaded,
        "chunk_count": len(_chunks),
        "embedding_model": EMBED_MODEL,
        "matrix_shape": list(_matrix.shape) if _matrix is not None else None,
        "cache_exists": CACHE_PATH.exists(),
    }
