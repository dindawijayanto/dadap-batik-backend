<p align="center">
  <img src="https://capsule-render.vercel.app/api?type=waving&color=0:8b5e3c,50:c2a27c,100:e8d8c3&height=150&section=header&text=Dadap%20Batik%20%C2%B7%20Try-On%20API&fontSize=38&fontColor=ffffff&animation=fadeIn&fontAlignY=40&desc=The%20little%20server%20that%20talks%20to%20Gemini%20%E2%9C%A8&descAlignY=62&descSize=15" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-route%20handler-000000?style=for-the-badge&logo=nextdotjs&logoColor=white" />
  <img src="https://img.shields.io/badge/Gemini-image%20generation-4285F4?style=for-the-badge&logo=googlegemini&logoColor=white" />
</p>

## 👘 What is this?

The backend for the [Dadap Batik](https://github.com/dindawijayanto/dadap-batik) virtual try-on. It receives a **batik motif image** and a **base model image**, asks Gemini to dress the model in that batik, and sends back a realistic mockup.

It exists for one big reason: 🔐 **the Gemini API key must never reach the browser.** The frontend only talks to this API, and only this server knows the key.

## 🔌 Endpoint

### `POST /api/try-on`

```json
{
  "fabricImageUrl": "https://.../motif.png",
  "modelImageUrl": "https://.../models/female_m_long.png",
  "gender": "female",
  "clothingType": "long"
}
```

✅ Success: `{ "success": true, "image": "data:image/png;base64,..." }`
❌ Error: `{ "success": false, "message": "..." }` with status `400`, `422`, `429`, or `502`

## 🛡️ Safety guards

| Guard | What it does |
|---|---|
| 🔑 Server-only key | `GEMINI_API_KEY` is read only on the server and is not prefixed with `NEXT_PUBLIC_` |
| 🌐 CORS allowlist | Only origins in `ALLOWED_ORIGINS` can call the API from a browser |
| ⏱️ Rate limit | Per IP: 5 requests per minute and 50 per day |
| 📦 Input limits | Remote images are capped at 8 MB, and Gemini calls time out after 120 s |

> ℹ️ The rate limiter lives in memory, so on multi-instance serverless hosting each instance counts separately. For heavier traffic, swap it for a shared store such as Upstash Redis.

## 🚀 Run it locally

```bash
git clone https://github.com/dindawijayanto/dadap-batik-backend.git
cd dadap-batik-backend
npm install
cp .env.example .env     # then fill in your own values
npm run dev              # http://localhost:3001
```

| Variable | Description |
|---|---|
| `GEMINI_API_KEY` | Your Google AI Studio key (server-only) |
| `ALLOWED_ORIGINS` | Comma-separated frontend origins, e.g. `http://localhost:5173` |

## 📁 Structure

```
app/api/try-on/route.js   # the endpoint: CORS, rate limit, validation
lib/geminiService.js      # builds the prompt and calls Gemini
lib/rateLimit.js          # in-memory sliding-window limiter
```

## 🧩 Project family

[dadap-batik](https://github.com/dindawijayanto/dadap-batik) (website) · **dadap-batik-backend** (this repo) · [dadap-batik-crm](https://github.com/dindawijayanto/dadap-batik-crm) (admin)

<p align="center">Made with 🤎 by <a href="https://github.com/dindawijayanto">Dinda</a></p>
