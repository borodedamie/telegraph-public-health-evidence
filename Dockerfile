FROM node:20-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY telegraph ./telegraph
EXPOSE 8080
USER node
CMD ["node", "src/server.js"]