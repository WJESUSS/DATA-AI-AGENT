import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { installCsrfFetchInterceptor } from './services/httpClient.ts';

installCsrfFetchInterceptor();

createRoot(document.getElementById('root')!).render(<App />);
