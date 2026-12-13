FROM node:22-alpine

WORKDIR /app
COPY mcp/mac-deck-mcp.js /app/mac-deck-mcp.js

USER node
ENTRYPOINT ["node", "/app/mac-deck-mcp.js"]
