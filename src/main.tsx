import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { installCsrfFetchInterceptor } from './services/httpClient.ts';
import { installVitePreloadErrorHandler } from './utils/lazyWithRetry.ts';

installCsrfFetchInterceptor();
installVitePreloadErrorHandler();

createRoot(document.getElementById('root')!).render(<App />);
