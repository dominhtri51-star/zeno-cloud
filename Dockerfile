# Multi-stage Dockerfile for Zeno Solar Platform
FROM node:20-alpine AS builder

WORKDIR /app

# Build Client
COPY client/package*.json ./client/
RUN cd client && npm install

COPY client/ ./client/
RUN cd client && npm run build

# Setup Server
FROM node:20-alpine AS runner

WORKDIR /app

COPY server/package*.json ./server/
RUN cd server && npm install --production

COPY server/ ./server/
COPY --from=builder /app/client/dist ./client/dist

EXPOSE 8080

ENV PORT=8080
ENV NODE_ENV=production
ENV TZ=Asia/Ho_Chi_Minh

WORKDIR /app/server
CMD ["node", "src/server.js"]
