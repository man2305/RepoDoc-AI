FROM node:20-slim

RUN apt-get update && apt-get install -y python3 python3-pip python3-venv && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY backend/package*.json ./
RUN npm install --production

COPY backend/ ./

RUN python3 -m venv venv && venv/bin/pip install --upgrade pip && venv/bin/pip install -r python-service/requirements.txt

RUN mkdir -p temp/uploads

EXPOSE 10000

CMD ["node", "src/server.js"]
