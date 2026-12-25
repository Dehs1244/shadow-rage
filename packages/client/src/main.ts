import './styles/index.css';
import { Devtools } from './devtools/panel';
import { Runtime } from './mp/runtime';

const params = new URLSearchParams(location.search);
const name = params.get('name') || `Player_${Math.floor(Math.random() * 900 + 100)}`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const overlay = $('overlay');

function showOverlay(title: string, sub: string, button?: { label: string; onClick: () => void }): void {
  overlay.innerHTML = `<div class="overlay-box"><h2></h2><p></p></div>`;

  overlay.querySelector('h2')!.textContent = title;
  overlay.querySelector('p')!.textContent = sub;

  if (button) {
    const b = document.createElement('button');
    b.textContent = button.label;
    b.onclick = button.onClick;
    overlay.querySelector('.overlay-box')!.appendChild(b);
  }

  overlay.classList.add('visible');
}

function waitForHost(): void {
  showOverlay('Disconnected from the Shadow Rage host', 'Waiting for the server to come back...');
  const poll = async () => {
    try {
      const res = await fetch('/__shadowrage/ping', { cache: 'no-store' });
      if (res.ok) {
        location.reload();
        return;
      }
    } catch {
      /* still down */
    }
    setTimeout(poll, 1000);
  };
  setTimeout(poll, 500);
}

const rt = new Runtime(
  {
    scene: $<HTMLCanvasElement>('scene'),
    overlay: $<HTMLCanvasElement>('overlay2d'),
    labels: $('labels'),
    browsers: $('browsers'),
    hud: $('hud'),
  },
  name,
  {
    onDisconnect: (kicked) => {
      if (kicked !== null) {
        showOverlay('You were kicked', kicked, { label: 'Reconnect', onClick: () => location.reload() });
      } else {
        waitForHost();
      }
    },
  },
);

rt.devtools = new Devtools(rt, $('devtools'));
document.body.classList.add('devtools-open');

(window as any).shadowrage = rt;
