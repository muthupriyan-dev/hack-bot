# HACKBOT
 
A simple AI chatbot web app built with **React**, **Vite** and **Express**.
 
**Live demo:** https://hackbot-5yxw.onrender.com/
 
## Features
 
- Chat with an AI assistant, with Markdown and code highlighting in replies
- Chat history saved in your browser (IndexedDB)
- Search, rename, clear and delete conversations
- Retry or regenerate a reply
- Copy replies and code blocks
- Light and dark themes
- Optional access code and rate limit (10 chat requests per minute)
 
## Tech stack
 
| Part | Technology |
|---|---|
| Frontend | React 18, Vite, CSS |
| Backend | Node.js, Express, Helmet |
| AI | OpenAI-compatible API (default: abliteration.ai) |
| Storage | IndexedDB (chats), localStorage (theme, access code) |
 
## Project structure
 
```
hack-bot-main/
├── public/          Icons, web manifest, service worker
├── server/
│   ├── index.js     API server
│   └── test-ai.js   AI connection test
├── src/
│   ├── main.jsx     React entry point
│   ├── App.jsx      UI components
│   ├── storage.js   Saving and loading chats
│   ├── styles.css
│   └── polish.css
├── index.html
└── package.json
```
 
## Setup
 
You need Node.js 22 or later, an AI API key and an internet connection.
 
1. Install the packages:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and set `ABLITERATION_API_KEY` (or `AI_API_KEY`).
 
### Development
 
Run these in two separate terminals:
 
```bash
npm run server
npm run dev
```
 
Open the address that Vite prints (usually http://localhost:5173).
 
### Production
 
```bash
npm run build
npm run server
```
 
Open http://localhost:3001.
 
## Environment variables
 
| Name | Purpose |
|---|---|
| `PORT` | Server port (default 3001) |
| `ABLITERATION_API_KEY` | API key for the default provider |
| `AI_API_KEY` | API key, used first if set |
| `AI_API_KEY_2` to `AI_API_KEY_5` | Optional backup keys |
| `AI_BASE_URL` | Use another OpenAI-compatible provider |
| `AI_MODEL` | Model name for that provider |
| `ACCESS_CODE` | Optional password needed to chat |
 
Never commit your `.env` file.
 
## API
 
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Server and AI setup status |
| GET | `/api/credits` | Remaining credit (default provider only) |
| POST | `/api/chat` | Send messages and get a reply |
