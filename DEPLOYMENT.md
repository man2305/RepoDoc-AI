# Deployment Guide — RepoDoc AI

## Order of Operations

1. **Deploy Backend first** (Render)
2. **Get the backend URL** from Render dashboard
3. **Set frontend environment variable** `VITE_API_URL` to the backend URL
4. **Deploy Frontend** (Vercel)

---

## Backend Deployment (Render)

### Prerequisites
- Render account (https://render.com)
- GitHub repository connected

### Steps

1. **Create a new Web Service on Render**
   - Go to Dashboard → New → Web Service
   - Connect your GitHub repository
   - Select the `backend` folder as the root directory

2. **Configure the service**
   - **Name:** `repodoc-backend`
   - **Runtime:** Node
   - **Build Command:**
     ```
     npm install
     ```
   - **Start Command:**
     ```
     node src/server.js
     ```
   - **Health Check Path:**
     ```
     /api/health
     ```

3. **Set Environment Variables** (in Render Dashboard → Environment)
   ```
   NODE_ENV=production
   PORT=10000
   MONGODB_URI=<your-mongodb-atlas-connection-string>
   GOOGLE_CLIENT_ID=<your-google-oauth-client-id>
   GOOGLE_CLIENT_SECRET=<your-google-oauth-client-secret>
   JWT_SECRET=<your-jwt-secret>
   GEMINI_API_KEY=<your-gemini-api-key>
   GROQ_API_KEY=<your-groq-api-key>
   GROQ_CHAT_MODEL=openai/gpt-oss-120b
   CORS_ORIGIN=<your-vercel-frontend-url>
   MAX_UPLOAD_SIZE_MB=50
   ```

4. **Deploy**
   - Click "Create Web Service"
   - Wait for the build to complete
   - Note the URL (e.g., `https://repodoc-backend.onrender.com`)

### Post-Deploy Smoke Test
```bash
# Test health endpoint
curl https://repodoc-backend.onrender.com/api/health

# Expected: {"status":"ok","timestamp":"...","uptime":...}
```

---

## Frontend Deployment (Vercel)

### Prerequisites
- Vercel account (https://vercel.com)
- GitHub repository connected
- Backend URL from Render deployment

### Steps

1. **Create a new project on Vercel**
   - Go to Dashboard → Add New → Project
   - Import your GitHub repository
   - Select the `frontend` folder as the root directory

2. **Configure the project**
   - **Framework Preset:** Vite
   - **Root Directory:** `frontend`
   - **Build Command:**
     ```
     npm run build
     ```
   - **Output Directory:**
     ```
     dist
     ```

3. **Set Environment Variables** (in Vercel Dashboard → Settings → Environment Variables)
   ```
   VITE_API_URL=https://repodoc-backend.onrender.com
   ```

4. **Deploy**
   - Click "Deploy"
   - Wait for the build to complete
   - Note the URL (e.g., `https://repodoc-frontend.vercel.app`)

### Update Backend CORS
After frontend deployment, update the backend's `CORS_ORIGIN` environment variable in Render:
```
CORS_ORIGIN=https://repodoc-frontend.vercel.app
```

### Post-Deploy Smoke Test
1. Open the frontend URL in a browser
2. Enter a valid GitHub repository URL (e.g., `https://github.com/expressjs/express`)
3. Click "Generate README"
4. Verify the README is generated and displayed correctly
5. Test the download button

---

## Environment Variables Reference

| Variable | Where to Set | Description |
|----------|--------------|-------------|
| `NODE_ENV` | Render | Set to `production` |
| `PORT` | Render | Use `10000` (Render default) |
| `MONGODB_URI` | Render | MongoDB Atlas connection string |
| `GOOGLE_CLIENT_ID` | Render | Google OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | Render | Google OAuth client secret |
| `JWT_SECRET` | Render | Random string for JWT signing |
| `GEMINI_API_KEY` | Render | Gemini embeddings key |
| `GROQ_API_KEY` | Render | Groq generation key (required for AI responses) |
| `GROQ_CHAT_MODEL` | Render | Generation model (default: openai/gpt-oss-120b) |
| `CORS_ORIGIN` | Render | Frontend URL for CORS |
| `MAX_UPLOAD_SIZE_MB` | Render | Max ZIP upload size (default: 50) |
| `VITE_API_URL` | Vercel | Backend API URL |

---

## Troubleshooting

### Backend Issues
- **Build fails:** Check Node.js version in Render (should be 18+)
- **MongoDB connection error:** Verify `MONGODB_URI` and IP whitelist in MongoDB Atlas
- **CORS errors:** Ensure `CORS_ORIGIN` matches your Vercel URL exactly

### Frontend Issues
- **API calls fail:** Verify `VITE_API_URL` is set correctly
- **Build fails:** Check Node.js version (should be 18+)

### Common Issues
- **502 Bad Gateway:** Backend may be cold-starting (Render free tier), wait 30-60 seconds
- **Function timeout:** Large repos may take time, consider upgrading Render plan

---

## Free Tier Limitations

### Render (Free)
- 750 hours/month
- Spins down after 15 minutes of inactivity
- Cold start delay: 30-60 seconds

### Vercel (Free)
- 100GB bandwidth/month
- Serverless functions: 10s timeout (Hobby)
- Good for frontend hosting

---

## Production Recommendations

1. **Upgrade Render plan** for always-on backend (no cold starts)
2. **Add rate limiting** to prevent abuse
3. **Set up monitoring** with Render's built-in metrics
4. **Enable Vercel Analytics** for frontend performance
5. **Consider caching** for frequently analyzed repos
6. **Set up CI/CD** for automatic deployments on push
Before deploying this revision, set the Groq key, verify the configured model is available, and run the live evaluation against a test Atlas database. Existing Gemini embeddings and Atlas vector indexes do not change.
