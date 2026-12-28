// Runs beside the page, in the thread of the sound: gathers a tenth of a second, then gives it over.
class Tap extends AudioWorkletProcessor {
  held = new Float32Array(1600);
  count = 0;
  over = false;

  constructor() {
    super();
    // The end of the last word is in what is not full yet.
    this.port.onmessage = () => {
      this.over = true;
      this.port.postMessage(this.held.slice(0, this.count));
      this.port.postMessage(null);
    };
  }

  process([input]) {
    if (this.over) return false;
    const heard = input[0];
    for (let i = 0; heard && i < heard.length; i += 1) {
      this.held[this.count] = heard[i];
      this.count += 1;
      if (this.count < this.held.length) continue;
      this.port.postMessage(this.held, [this.held.buffer]);
      this.held = new Float32Array(1600);
      this.count = 0;
    }
    return true;
  }
}
registerProcessor("tap", Tap);
