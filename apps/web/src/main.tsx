import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

// Yazı tipleri pakete gömülür (çevrimdışı). latin-ext alt kümesi Türkçe karakterleri kapsar.
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-serif/400.css';
import '@fontsource/ibm-plex-serif/400-italic.css';
import '@fontsource/ibm-plex-serif/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './styles.css';

import { App } from './App.tsx';
import { captureLocalKey, yerelAnahtarAl } from './api.ts';

// `yonga ui` adresindeki ?anahtar=… değerini sakla ve adres çubuğundan kaldır; anahtar yoksa yerel ajandan iste.
captureLocalKey();
await yerelAnahtarAl();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
