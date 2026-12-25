import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import '@rosematcha/design/tokens.css';
import '@rosematcha/design/fonts/personal.css';
import '@rosematcha/design/base.css';
import '@rosematcha/design/shell.css';
import '@rosematcha/design/button.css';
import '@rosematcha/design/field.css';
import '@rosematcha/design/form.css';
import '@rosematcha/design/menu.css';
import '@rosematcha/design/checkbox.css';
import '@rosematcha/design/table.css';
import '@rosematcha/design/empty.css';
import '@rosematcha/design/skeleton.css';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
