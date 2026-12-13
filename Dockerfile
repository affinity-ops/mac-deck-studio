# Dockerfile for Mac Deck Studio Local MCP Server (mac-deck-mcp)
# Satisfies Glama automated safety/quality inspection, Smithery stdio builds,
# and Official MCP Registry OCI metadata.

FROM node:22-alpine

LABEL org.opencontainers.image.title="Mac Deck Studio MCP Server"
LABEL org.opencontainers.image.description="Zero-dependency local macOS Stream Deck & companion display MCP server for Claude Desktop, Claude Code, Cursor, and Google Antigravity."
LABEL org.opencontainers.image.url="https://affinity-ops.github.io/mac-deck-studio/"
LABEL org.opencontainers.image.source="https://github.com/affinity-ops/mac-deck-studio"
LABEL org.opencontainers.image.licenses="MIT"
LABEL io.modelcontextprotocol.server.name="io.github.affinity-ops/mac-deck-studio"

WORKDIR /app
COPY mcp/mac-deck-mcp.js /app/mac-deck-mcp.js

RUN chmod 0755 /app/mac-deck-mcp.js \
    && chown -R node:node /app

USER node

ENTRYPOINT ["node", "/app/mac-deck-mcp.js"]
