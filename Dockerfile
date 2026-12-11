FROM node:22-alpine

WORKDIR /usr/src/app

COPY package*.json ./
RUN npm install

COPY . .

EXPOSE 8000 9229

CMD ["sh", "-c", "npx nodemon -L --inspect=0.0.0.0:9229 src/server.js --host ${SERVER_HOST:-0.0.0.0} --port ${SERVER_PORT:-8000} --photos-dir ${PHOTOS_DIR:-/app/data/photos}"]