import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {initSmartTvEnvironment} from './utils/tvEnvironment';

initSmartTvEnvironment();

createRoot(document.getElementById('root')!).render(<App />);
