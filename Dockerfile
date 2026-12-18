FROM node:22-alpine

WORKDIR /app

COPY package.json ./
COPY api ./api
COPY index.html server.js pairing_requests.sql ./

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["npm", "start"]
