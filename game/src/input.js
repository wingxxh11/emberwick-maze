// input.js — keyboard and mouse: WASD/arrows steer the keeper, Space
// fires the flare, a click routes the keeper to that cell, V toggles the
// full-maze view, M mutes, R retries, Enter descends after a clear.

import { DIRECTIONS, cellIndex } from './maze.js';
import { PLAY_RECT, viewTransform } from './render.js';

const KEY_DIRECTIONS = {
  ArrowUp: DIRECTIONS[0], KeyW: DIRECTIONS[0],
  ArrowRight: DIRECTIONS[1], KeyD: DIRECTIONS[1],
  ArrowDown: DIRECTIONS[2], KeyS: DIRECTIONS[2],
  ArrowLeft: DIRECTIONS[3], KeyA: DIRECTIONS[3],
};

export function attachInput(canvas, game, actions) {
  const held = new Set();

  window.addEventListener('keydown', (event) => {
    if (event.repeat) return;
    const direction = KEY_DIRECTIONS[event.code];
    if (direction) {
      event.preventDefault();
      held.add(event.code);
      game.heldDirection = direction;
      return;
    }
    if (event.code === 'Space') {
      event.preventDefault();
      actions.useFlare(game);
    } else if (event.code === 'KeyV') {
      actions.toggleView(game);
    } else if (event.code === 'KeyM') {
      actions.toggleMute();
    } else if (event.code === 'KeyR') {
      actions.retryLevel(game);
    } else if (event.code === 'Enter') {
      actions.nextLevel(game);
    }
  });

  window.addEventListener('keyup', (event) => {
    held.delete(event.code);
    if (held.size === 0) {
      game.heldDirection = null;
    } else {
      const last = [...held].pop();
      game.heldDirection = KEY_DIRECTIONS[last] || null;
    }
  });

  canvas.addEventListener('pointerdown', (event) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const px = (event.clientX - rect.left) * scaleX;
    const py = (event.clientY - rect.top) * scaleY;
    if (px < PLAY_RECT.x || px > PLAY_RECT.x + PLAY_RECT.w) return;
    if (py < PLAY_RECT.y || py > PLAY_RECT.y + PLAY_RECT.h) return;
    const view = viewTransform(game);
    const cellX = view.camX + Math.floor((px - view.originX) / view.cell);
    const cellY = view.camY + Math.floor((py - view.originY) / view.cell);
    if (cellX < 0 || cellY < 0 || cellX >= game.size || cellY >= game.size) return;
    actions.walkTo(game, cellIndex(game.size, cellX, cellY));
  });
}
