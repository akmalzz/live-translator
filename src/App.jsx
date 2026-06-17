import React, { useState, useEffect, useRef } from 'react';
import { Mic, Square, Loader2, Globe, Sparkles } from 'lucide-react';
import { setupAudioCapture, arrayBufferToBase64 } from './audioUtils';
import { GoogleGenAI } from '@google/genai';
import './index.css';

const API_KEY = import.meta.env.VITE_GEMINI_API_KEY;

function App() {
  const [isListening, setIsListening] = useState(false);
  const [subtitles, setSubtitles] = useState([]); // Will hold completed sentences
  const [errorMsg, setErrorMsg] = useState(null);

  const streamRef = useRef(null);
  const sessionRef = useRef(null);
  const cleanupAudioRef = useRef(null);
  const subtitlesContainerRef = useRef(null);

  // Auto-scroll to bottom of subtitles
  useEffect(() => {
    if (subtitlesContainerRef.current) {
      subtitlesContainerRef.current.scrollTop = subtitlesContainerRef.current.scrollHeight;
    }
  }, [subtitles]);

  // Function to ask standard Gemini for a Norwegian answer
  const generateNorwegianAnswer = async (englishText) => {
    if (!API_KEY || API_KEY === 'your_api_key_here') return;
    try {
      const prompt = `You are listening to an English translation of a Norwegian conversation: "${englishText}". 
If this contains a question, answer it concisely IN NORWEGIAN. If it does not contain a question, return nothing.`;

      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent?key=${API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
      });
      const json = await response.json();
      if (json.candidates && json.candidates[0].content.parts[0].text) {
        const answer = json.candidates[0].content.parts[0].text.trim();
        if (answer) {
          // Find the last subtitle and attach the answer
          setSubtitles(prev => {
            if (prev.length === 0) return prev;
            const newArray = [...prev];
            const lastIndex = newArray.length - 1;
            newArray[lastIndex] = { ...newArray[lastIndex], answer };
            return newArray;
          });
        }
      }
    } catch (e) {
      console.error("Answer gen error:", e);
    }
  };

  const startListening = async () => {
    if (!API_KEY || API_KEY === 'your_api_key_here') {
      setErrorMsg('API Key is missing in .env.local!');
      return;
    }

    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true
      });

      if (stream.getAudioTracks().length === 0) {
        alert("Please make sure to check 'Also share tab audio' in the popup!");
        stream.getTracks().forEach(track => track.stop());
        return;
      }

      streamRef.current = stream;

      // 1. Establish WebSocket Connection using official GoogleGenAI SDK
      const ai = new GoogleGenAI({ apiKey: API_KEY, httpOptions: { apiVersion: 'v1alpha' } });
      
      const session = await ai.live.connect({
        model: 'models/gemini-3.5-live-translate-preview',
        config: {
          generationConfig: {
            responseModalities: ["AUDIO"]
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          translationConfig: {
            targetLanguageCode: "en"
          }
        },
        callbacks: {
          onopen: () => {
            setIsListening(true);
          },
          onmessage: (data) => {
            console.log("SDK Message Received:", data);
            const serverContent = data.serverContent || data.server_content;
            if (serverContent) {
              const outputTranscription = serverContent.outputTranscription || serverContent.output_transcription;
              if (outputTranscription) {
                 const text = outputTranscription.text;
                 if (text) {
                   setSubtitles(prev => [...prev, {
                     id: Date.now().toString() + Math.random().toString(),
                     text: text,
                     answer: null
                   }]);
                   
                   generateNorwegianAnswer(text);
                 }
              }
            }
          },
          onerror: (err) => {
            console.error("WebSocket Error:", err);
            setErrorMsg("Live API connection failed. Check console for details.");
            stopListening();
          },
          onclose: (event) => {
            console.log("WebSocket Closed:", event.code, event.reason);
            if (event.code !== 1000 && event.code !== 1005) {
              setErrorMsg(`API Closed Connection: Code ${event.code}`);
            }
            stopListening();
          }
        }
      });

      sessionRef.current = session;

      // 2. Start capturing raw PCM audio and streaming it via the SDK
      cleanupAudioRef.current = await setupAudioCapture(stream, (pcm16Array) => {
        if (sessionRef.current && sessionRef.current.conn) {
          const base64 = arrayBufferToBase64(pcm16Array.buffer);
          // Bypass SDK wrapper bug by sending the raw realtimeInput JSON directly over the connection
          sessionRef.current.conn.send(JSON.stringify({
            realtimeInput: {
              mediaChunks: [{
                mimeType: "audio/pcm;rate=16000",
                data: base64
              }]
            }
          }));
        }
      });

      stream.getVideoTracks()[0].onended = () => {
        stopListening();
      };

    } catch (err) {
      console.error("Error accessing media devices.", err);
      if (err.name !== 'NotAllowedError') {
        setErrorMsg(err.message);
      }
    }
  };

  const stopListening = () => {
    if (sessionRef.current) {
      // SDK might not have a close method on session, but let's try close or close on conn
      try {
        if (typeof sessionRef.current.close === 'function') {
          sessionRef.current.close();
        } else if (sessionRef.current.conn && typeof sessionRef.current.conn.close === 'function') {
          sessionRef.current.conn.close();
        }
      } catch (e) {}
      sessionRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (cleanupAudioRef.current) {
      cleanupAudioRef.current();
      cleanupAudioRef.current = null;
    }
    setIsListening(false);
  };

  return (
    <div className="app-container">
      <div className="header">
        <h1>Live Tab Translator</h1>
        <p>Ultra Low-Latency Streaming via Gemini Live API</p>
      </div>

      <div className="glass-panel">
        <div className="controls" style={{ flexWrap: 'wrap' }}>
          {errorMsg ? (
            <div className="status-badge" style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}>
              Error: {errorMsg}
            </div>
          ) : (
            <div className={`status-badge ${isListening ? 'active' : ''}`}>
              <div className={`pulse ${isListening ? 'active' : ''}`}></div>
              {isListening ? 'Streaming Audio (Real-Time)' : 'Ready to translate'}
            </div>
          )}

          {!isListening ? (
            <button 
              className="btn btn-primary" 
              onClick={startListening}
            >
              <Mic size={20} />
              Start Listening
            </button>
          ) : (
            <button 
              className="btn btn-danger" 
              onClick={stopListening}
            >
              <Square size={20} />
              Stop
            </button>
          )}
        </div>

        {(!API_KEY || API_KEY === 'your_api_key_here') && (
          <div style={{ marginTop: '1rem', textAlign: 'center', fontSize: '0.875rem', color: '#ef4444', fontWeight: 600 }}>
            ⚠️ Gemini API Key not found in .env.local. The app will not work without it.
          </div>
        )}
      </div>

      <div className="glass-panel subtitles-container" ref={subtitlesContainerRef}>
        {subtitles.length === 0 && (
          <div style={{ color: 'var(--text-muted)', textAlign: 'center', marginTop: '2rem' }}>
            <Globe size={48} style={{ opacity: 0.2, margin: '0 auto 1rem' }} />
            <p>Select a Chrome Tab with Norwegian audio.</p>
            <p style={{ fontSize: '0.875rem', marginTop: '0.5rem' }}>English subtitles and Norwegian answers will stream here instantly.</p>
          </div>
        )}
        
        {subtitles.map((sub) => (
          <div key={sub.id} className="subtitle-block">
            {sub.text && (
              <div className="subtitle-line">
                {sub.text}
              </div>
            )}
            {sub.answer && (
              <div className="gemini-answer">
                <Sparkles size={16} />
                <span>{sub.answer}</span>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default App;
