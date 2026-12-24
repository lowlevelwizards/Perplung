FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY index.html ./
COPY assets ./assets
COPY src ./src
COPY server ./server
ENV NODE_ENV=production HOST=0.0.0.0 PORT=2567
EXPOSE 2567
USER node
CMD ["node","server/index.js"]
