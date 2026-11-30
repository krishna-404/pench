// Big-screen sound (placeholder until the sound milestone lands).
// Interface used by main.js and commands.js:
//   new HostAudio(game) · unlock() · update(dt) · setMaster(v) · setMusic(on) · setSfx(on)
//   play(name) · state() → { vol, music, sfx, unlocked }
import { CFG } from '../config.js';

export class HostAudio {
  constructor(game) {
    this.g = game;
    this.vol = CFG.audio.MASTER;
    this.music = true;
    this.sfx = true;
    this.unlocked = false;
  }

  unlock() { this.unlocked = true; }
  update() {}
  setMaster(v) { this.vol = v; }
  setMusic(on) { this.music = !!on; }
  setSfx(on) { this.sfx = !!on; }
  play() {}
  state() { return { vol: this.vol, music: this.music, sfx: this.sfx, unlocked: this.unlocked }; }
}
