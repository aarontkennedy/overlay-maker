import './style.css';
import { start } from './ui/editor';

const root = document.getElementById('app')!;
start(root).then(
  (ed) => ((window as unknown as { editor: unknown }).editor = ed),
  (err) => {
    root.textContent = `Overlay Maker couldn’t start: ${err instanceof Error ? err.message : String(err)}`;
  },
);
