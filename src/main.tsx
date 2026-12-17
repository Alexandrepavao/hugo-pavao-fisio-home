import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import './styles/app.css'
import './styles/glass.css'
import './styles/conversas.css'
import { ligarAnalytics, resposta } from './lib/consent'

// Google Analytics só para quem já aceitou os cookies (o aviso fica em components/CookieNotice).
if (resposta() === "1") ligarAnalytics();

createRoot(document.getElementById("root")!).render(<App />);

// PWA dos portais: o service worker só entra em produção/preview publicados (nunca no servidor de desenvolvimento) e nunca guarda dado de API (ver public/sw.js).
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => { void navigator.serviceWorker.register("/sw.js").catch(() => { /* sem service worker o app segue funcionando normalmente */ }); });
}
