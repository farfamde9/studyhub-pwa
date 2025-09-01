
# StudyHub - Twilio-ready Scheduler (HTML/CSS/JS + Node.js)

This project is a local-ready scheduler with Twilio OTP support and a redesigned Teacher dashboard.

## Features added
- Twilio SMS OTP (optional; uses environment variables)
- Teacher dashboard: create classes, view classes
- Events, file attachments, chat, WebRTC signaling
- Local JSON storage (data/*.json) — development only

## Setup
1. Install Node.js (v18+).
2. Extract the ZIP file.
3. Install dependencies:
   ```bash
   npm install
   ```
4. (Optional) Configure Twilio to send real SMS:
   - Create a Twilio account and get `Account SID`, `Auth Token`, and a Twilio phone number.
   - Set environment variables before starting the server:
     ```bash
     export TWILIO_ACCOUNT_SID="AC..."
     export TWILIO_AUTH_TOKEN="your_auth_token"
     export TWILIO_FROM="+1XXXXXXXXX"
     ```
   - On Windows (PowerShell):
     ```powershell
     $env:TWILIO_ACCOUNT_SID="AC..."; $env:TWILIO_AUTH_TOKEN="..."; $env:TWILIO_FROM="+1..."
     ```
5. Start the server:
   ```bash
   npm start
   ```
6. Open `http://localhost:3000` in the browser. Allow camera and notifications when requested.

## Security notes
- This project uses JSON files for storage and returns `debugCode` in OTP responses when Twilio is not configured — **remove debug behavior before production**.
- For production, replace file storage with a real database, secure endpoints, rate-limit OTP, and use HTTPS + TURN server for WebRTC reliability.
