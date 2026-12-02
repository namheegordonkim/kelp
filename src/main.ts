import p5 from "p5";

declare const BUILD_ID: string;

// The whole game lives in this one object; every frame reads input, updates it, and draws it.
const G = {
  radius: 3,
  size: 30,
  tiles: [] as { q: number; r: number; settled: boolean }[],
  selected: -1,
  wasPressed: false,
};

for (let q = -G.radius; q <= G.radius; q++) {
  for (let r = -G.radius; r <= G.radius; r++) {
    if (Math.abs(q + r) <= G.radius) G.tiles.push({ q, r, settled: false });
  }
}

new p5((p: p5) => {
  p.setup = () => {
    p.createCanvas(p.windowWidth, p.windowHeight);
  };

  p.windowResized = () => {
    p.resizeCanvas(p.windowWidth, p.windowHeight);
  };

  p.draw = () => {
    // Fit the map to the screen (pointy-top hexes).
    const cx = p.width / 2;
    const cy = p.height / 2;
    G.size = Math.min((p.width * 0.9) / ((2 * G.radius + 1) * Math.sqrt(3)), (p.height * 0.8) / (3 * G.radius + 2));

    // Input: poll the pointer and act only on the frame it goes down.
    const justPressed = p.mouseIsPressed && !G.wasPressed;
    G.wasPressed = p.mouseIsPressed;

    // Pointer position to axial hex coordinates, with cube rounding.
    const px = p.mouseX - cx;
    const py = p.mouseY - cy;
    const fq = ((Math.sqrt(3) / 3) * px - py / 3) / G.size;
    const fr = ((2 / 3) * py) / G.size;
    const fs = -fq - fr;
    let rq = Math.round(fq);
    let rr = Math.round(fr);
    const rs = Math.round(fs);
    const dq = Math.abs(rq - fq);
    const dr = Math.abs(rr - fr);
    const ds = Math.abs(rs - fs);
    if (dq > dr && dq > ds) rq = -rr - rs;
    else if (dr > ds) rr = -rq - rs;
    const hovered = G.tiles.findIndex((t) => t.q === rq && t.r === rr);

    // Update: tap a hex to select it; tap the selected hex again to toggle a settlement.
    if (justPressed && hovered >= 0) {
      if (hovered === G.selected) G.tiles[hovered].settled = !G.tiles[hovered].settled;
      G.selected = hovered;
    }

    // Draw everything from G.
    p.background(24, 32, 42);
    p.stroke(30);
    p.strokeWeight(1);
    for (let i = 0; i < G.tiles.length; i++) {
      const t = G.tiles[i];
      const x = cx + G.size * Math.sqrt(3) * (t.q + t.r / 2);
      const y = cy + G.size * 1.5 * t.r;
      if (t.settled) p.fill(205, 160, 70);
      else if (i === hovered) p.fill(80, 125, 90);
      else p.fill(55, 95, 68);
      p.beginShape();
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 180) * (60 * k - 30);
        p.vertex(x + G.size * Math.cos(a), y + G.size * Math.sin(a));
      }
      p.endShape(p.CLOSE);
    }

    // Outline the selected hex last so its neighbours do not cover the outline.
    const s = G.selected >= 0 ? G.tiles[G.selected] : null;
    if (s) {
      const x = cx + G.size * Math.sqrt(3) * (s.q + s.r / 2);
      const y = cy + G.size * 1.5 * s.r;
      p.noFill();
      p.stroke(255);
      p.strokeWeight(3);
      p.beginShape();
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 180) * (60 * k - 30);
        p.vertex(x + G.size * Math.cos(a), y + G.size * Math.sin(a));
      }
      p.endShape(p.CLOSE);
    }

    p.noStroke();
    p.fill(225);
    p.textSize(16);
    p.textAlign(p.LEFT, p.TOP);
    p.text(s ? `Hex (${s.q}, ${s.r})${s.settled ? ": settlement" : ""}. Tap again to toggle.` : "Tap a hex.", 12, 12);
    p.textSize(12);
    p.fill(140);
    p.text(`build ${BUILD_ID}`, 12, p.height - 24);
  };
});
