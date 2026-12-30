FROM node:22-alpine AS builder
# Prisma necesita OpenSSL para elegir su motor en Alpine
RUN apk add --no-cache openssl
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate
RUN npm run build
# Los scripts se compilan porque ts-node no existe en la imagen final
RUN npx tsc prisma/seed.ts prisma/create-admin.ts --outDir dist-seed --esModuleInterop --skipLibCheck --target ES2021 --module commonjs

FROM node:22-alpine AS runner
RUN apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm ci --only=production && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/dist-seed ./dist-seed
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/prisma ./prisma

# El proceso no necesita root; solo escribe en la carpeta de archivos
RUN mkdir -p /app/storage && chown node:node /app/storage
USER node

EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3001/health || exit 1

CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main"]
