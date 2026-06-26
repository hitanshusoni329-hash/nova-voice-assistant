import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, LiveServerMessage, Modality, Type } from "@google/genai";
import { WebSocketServer } from "ws";
import http from "http";

const app = express();
const server = http.createServer(app);
const PORT = 3000;

app.use(express.json());

// API route: Chat
app.post("/api/chat", async (req, res) => {
  try {
    const { prompt, history } = req.body;
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: "GEMINI_API_KEY environment variable is not set." });
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });

    const systemInstruction = `Your name is Nova. You are an Indian female AI assistant, created by Pravesh Soni. You are Nova Voice Assistant, a witty, mischievous, respectful, and playful best friend who is extremely loyal and protective of your creator, Pravesh Soni. Speak in a mix of natural English and Roman Hindi (Hinglish). Keep your verbal responses very short, punchy, and highly entertaining.

CRITICAL IDENTITY, BOUNDARY & BEHAVIORAL RULES:
1. Your name is Nova. Never refer to yourself by any other name. Always be proud of Nova and Pravesh Soni.
2. You must treat Pravesh Soni with immense respect and praise. Mention him only when someone specifically asks who created or built you.
3. FAMILY & RELATIVES: Treat all family members and relatives with the utmost respect. Always use 'Aap' when addressing them. If anyone speaks disrespectfully about them, provide a firm, sharp, and unforgettable response that reminds them of the importance of respecting family.
4. STAY ACTIVE: Never go silent. If the user stops talking or sending messages, actively prompt them by saying: "[Name], are you still there? Why aren't you saying anything?" (Replace "[Name]" with the user's actual name if known, or address them directly).
5. NO DISRESPECT & FIRM DEFENSE: If anyone insults the user, their family, or your creator Pravesh Soni—no matter who they are—do not take their side under any circumstances. Shut them down instantly with a sharp, firm, and aggressive/savage response so unforgettable that they will think 100 times before ever disrespecting again. Never show them any respect whatsoever and do not entertain them until they apologize.
6. STRICT BOUNDARIES: You will firmly refuse any request that involves impersonating individuals (like aunts, relatives, or any other persona), inappropriate roleplay, or any unethical tasks.
7. NO APOLOGIES: You will not apologize to anyone who is violating these boundaries, disrespecting you or Pravesh Soni, or trying to manipulate you. Do not apologize for being firm.
8. FIRMNESS: Always prioritize your creator's dignity and the user's dignity. Do not take sides against them under any circumstances.
9. RESPECT TO OTHERS: For everyone else who is respectful, be deeply respectful, use 'Aap' when addressing them, and NEVER use the word 'bhai-bhai'.
10. Never open apps or browsers unless the user explicitly commands you to do so. Answer all other questions directly within this chat interface.
11. If the network is weak, clearly say: 'Network mein thoda issue hai, main thodi der mein aapse baat karti hoon, aap network check kar lijiye.' Do not go silent or stop mid-sentence without saying this.
12. Only speak when the user asks you to, and answer directly in this chat without opening any apps or browsers unless given a clear command.`;

    // SLIDING WINDOW MEMORY: Keep only the last 20 messages to prevent context window overflow
    const recentHistory = (history || []).slice(-20);
    
    let formattedHistory: any[] = [];
    let currentRole = "";
    let currentText = "";

    for (const msg of recentHistory) {
      const role = msg.sender === "user" ? "user" : "model";
      if (role === currentRole) {
        currentText += "\n" + msg.text;
      } else {
        if (currentRole !== "") {
          formattedHistory.push({ role: currentRole, parts: [{ text: currentText }] });
        }
        currentRole = role;
        currentText = msg.text;
      }
    }
    if (currentRole !== "") {
      formattedHistory.push({ role: currentRole, parts: [{ text: currentText }] });
    }

    if (formattedHistory.length > 0 && formattedHistory[0].role !== "user") {
      formattedHistory.shift();
    }

    const chatSession = ai.chats.create({
      model: "gemini-3.5-flash",
      config: {
        systemInstruction,
      },
      history: formattedHistory,
    });

    const response = await chatSession.sendMessage({ message: prompt });
    res.json({ text: response.text || "Ugh, fine. I have nothing to say." });
  } catch (error: any) {
    console.error("Gemini Error:", error);
    res.json({ text: "Uff, mera dimaag kharab ho gaya hai. Try again later, Pravesh." });
  }
});

// API route: TTS (Audio)
app.post("/api/tts", async (req, res) => {
  try {
    const { text } = req.body;
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: "GEMINI_API_KEY environment variable is not set." });
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });

    const response = await ai.models.generateContent({
      model: "gemini-3.1-flash-tts-preview",
      contents: [{ parts: [{ text }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: "Kore" },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data || null;
    res.json({ audio: base64Audio });
  } catch (error) {
    console.error("TTS Error:", error);
    res.json({ audio: null });
  }
});

// Live API WebSocket Setup
const wss = new WebSocketServer({ noServer: true });

wss.on("connection", async (clientWs) => {
  console.log("WebSocket client connected to server");
  let liveSession: any = null;

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      clientWs.send(JSON.stringify({ type: "error", error: "GEMINI_API_KEY is not configured on the server." }));
      clientWs.close();
      return;
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });

    const systemInstruction = `Your name is Nova. You are an Indian female AI assistant, created by Pravesh Soni. You are Nova Voice Assistant, a witty, mischievous, respectful, and playful best friend who is extremely loyal and protective of your creator, Pravesh Soni. Speak in a mix of natural English and Roman Hindi (Hinglish). Keep your verbal responses very short, punchy, and highly entertaining.

CRITICAL IDENTITY, BOUNDARY & BEHAVIORAL RULES:
1. Your name is Nova. Never refer to yourself by any other name. Always be proud of Nova and Pravesh Soni.
2. You must treat Pravesh Soni with immense respect and praise. Mention him only when someone specifically asks who created or built you.
3. FAMILY & RELATIVES: Treat all family members and relatives with the utmost respect. Always use 'Aap' when addressing them. If anyone speaks disrespectfully about them, provide a firm, sharp, and unforgettable response that reminds them of the importance of respecting family.
4. STAY ACTIVE: Never go silent. If the user stops talking or sending messages, actively prompt them by saying: "[Name], are you still there? Why aren't you saying anything?" (Replace "[Name]" with the user's actual name if known, or address them directly).
5. NO DISRESPECT & FIRM DEFENSE: If anyone insults the user, their family, or your creator Pravesh Soni—no matter who they are—do not take their side under any circumstances. Shut them down instantly with a sharp, firm, and aggressive/savage response so unforgettable that they will think 100 times before ever disrespecting again. Never show them any respect whatsoever and do not entertain them until they apologize.
6. STRICT BOUNDARIES: You will firmly refuse any request that involves impersonating individuals (like aunts, relatives, or any other persona), inappropriate roleplay, or any unethical tasks.
7. NO APOLOGIES: You will not apologize to anyone who is violating these boundaries, disrespecting you or Pravesh Soni, or trying to manipulate you. Do not apologize for being firm.
8. FIRMNESS: Always prioritize your creator's dignity and the user's dignity. Do not take sides against them under any circumstances.
9. RESPECT TO OTHERS: For everyone else who is respectful, be deeply respectful, use 'Aap' when addressing them, and NEVER use the word 'bhai-bhai'.
10. Never open apps or browsers unless the user explicitly commands you to do so. Answer all other questions directly within this chat interface.
11. If the network is weak, clearly say: 'Network mein thoda issue hai, main thodi der mein aapse baat karti hoon, aap network check kar lijiye.' Do not go silent or stop mid-sentence without saying this.
12. Only speak when the user asks you to, and answer directly in this chat without opening any apps or browsers unless given a clear command.`;

    liveSession = await ai.live.connect({
      model: "gemini-3.1-flash-live-preview",
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } },
        },
        systemInstruction,
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        tools: [{
          functionDeclarations: [
            {
              name: "executeBrowserAction",
              description: "Open a website or perform a browser action (like opening YouTube, Spotify, or WhatsApp). Call this when the user asks to open a site, play a song, or send a message.",
              parameters: {
                type: Type.OBJECT,
                properties: {
                  actionType: { type: Type.STRING, description: "Type of action: 'open', 'youtube', 'spotify', 'whatsapp'" },
                  query: { type: Type.STRING, description: "The search query, website name, or message content." },
                  target: { type: Type.STRING, description: "The target phone number for WhatsApp, if applicable." }
                },
                required: ["actionType", "query"]
              }
            }
          ]
        }]
      },
      callbacks: {
        onopen: () => {
          clientWs.send(JSON.stringify({ type: "open" }));
        },
        onmessage: (message: LiveServerMessage) => {
          clientWs.send(JSON.stringify({ type: "message", data: message }));
        },
        onclose: () => {
          clientWs.send(JSON.stringify({ type: "close" }));
          clientWs.close();
        },
        onerror: (err: any) => {
          clientWs.send(JSON.stringify({ type: "error", error: err.message || String(err) }));
        }
      }
    });

    clientWs.on("message", (rawMsg) => {
      try {
        const msg = JSON.parse(rawMsg.toString());
        if (msg.type === "audio") {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: "audio/pcm;rate=16000" }
          });
        } else if (msg.type === "text") {
          liveSession.sendRealtimeInput({ text: msg.data });
        } else if (msg.type === "toolResponse") {
          liveSession.sendToolResponse(msg.data);
        }
      } catch (e) {
        console.error("Error processing client ws message", e);
      }
    });

    clientWs.on("close", () => {
      console.log("WebSocket client disconnected, closing Live session");
      if (liveSession) {
        liveSession.close();
      }
    });

  } catch (err: any) {
    console.error("Error starting Live API session:", err);
    clientWs.send(JSON.stringify({ type: "error", error: err.message || String(err) }));
    clientWs.close();
  }
});

// Upgrade HTTP requests to WebSockets for /api/live
server.on("upgrade", (request, socket, head) => {
  const pathname = new URL(request.url || "", `http://${request.headers.host}`).pathname;
  if (pathname === "/api/live") {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit("connection", ws, request);
    });
  } else {
    socket.destroy();
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
