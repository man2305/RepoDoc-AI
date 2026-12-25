# MongoDB Atlas Vector Search setup

This project uses the **existing MongoDB Atlas cluster** for code embeddings. Vector indexing is optional; README generation remains available without it.

1. Set \`MONGODB_URI\` and \`GEMINI_API_KEY\` in \`backend/.env\`. Never commit real secrets.
2. Set \`MONGODB_DB_NAME=repodoc_ai\`, \`VECTOR_INDEX_NAME=repodoc_code_vector\` and \`EMBEDDING_MODEL=gemini-embedding-001\`.
3. In Atlas, open the database and create a **Vector Search** index on collection \`repodoc_code_chunks\`, named \`repodoc_code_vector\`. Set this JSON definition:

\`\`\`json
{
  "fields": [
    { "type": "vector", "path": "embedding", "numDimensions": 768, "similarity": "cosine" },
    { "type": "filter", "path": "workspaceId" }
  ]
}
\`\`\`

4. Start the Node/Express backend as before. The backend connects to MongoDB on demand. Submit a public GitHub repository URL.
5. When indexing completes, the API response includes a short-lived \`codebase\` object with \`id\`, \`accessKey\`, and \`chunkCount\`. The frontend sends these opaque credentials for source retrieval. Tokens are stored only as SHA-256 digests server-side; repository indexes automatically expire in 24 hours.
6. Ask: “Where is authentication implemented?” Results will include retrieved file paths and line ranges.

## Notes

- Atlas indexing requires a tier/configuration that supports Vector Search; index readiness may take some time.
- This is a minimal demo-ready integration. It is **not a replacement for full user authentication or tenant authorization**. Do not submit private repositories or secrets to an untrusted public deployment.
- Source files are sent to the configured embedding provider; ensure you have permission to process them.
- Maximum 120 chunks by default; large repositories may be partially indexed. Increase \`MAX_CODE_CHUNKS\` cautiously.
- No embeddings are stored in GitHub. Actual integration tests require your Atlas credentials and Gemini API key in a trusted environment.
