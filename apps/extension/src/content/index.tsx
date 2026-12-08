import React from 'react';
import { createRoot } from 'react-dom/client';
import { YouTubeReactorApp } from './App.js';
import { SHADOW_STYLES } from './styles.js';

const HOST_ID = 'openlang-reactor-root';

function mount() {
  if (document.getElementById(HOST_ID)) return;
  console.log('[OpenLang][Content] Mounting Shadow DOM UI on', window.location.href);
  const host = document.createElement('div');
  host.id = HOST_ID;
  document.documentElement.appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });
  const styleEl = document.createElement('style');
  styleEl.textContent = SHADOW_STYLES;
  shadow.appendChild(styleEl);

  const container = document.createElement('div');
  shadow.appendChild(container);

  const root = createRoot(container);
  root.render(React.createElement(YouTubeReactorApp));
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount);
} else {
  mount();
}
