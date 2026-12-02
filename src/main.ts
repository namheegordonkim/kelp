import p5 from "p5";

declare const BUILD_ID: string;

// The whole game lives in this one object; every frame reads input, updates it, and draws it.
// Economy values are placeholders from the opening example in the notes: the pool starts at 10,
// and the capital has population 5 and yield 10; the quota of 30 makes idling fail.
const G = {
  radius: 3,
  size: 30,
  tiles: [] as { q: number; r: number; settled: boolean }[],
  selected: -1,
  wasPressed: false,
  ante: 1,
  round: 1,
  turn: 1,
  turnsPerRound: 3,
  quota: 30,
  startPool: 10,
  pool: 10,
  yieldPerTurn: 10,
  population: 5,
  phase: "play" as "play" | "met" | "missed",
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
    // Layout: a side panel in landscape, as in Balatro, and a top panel in portrait; the map gets the rest.
    const landscape = p.width > p.height;
    const panelW = landscape ? Math.min(320, p.width * 0.4) : p.width;
    const panelH = landscape ? p.height : 316;
    const mapX = landscape ? panelW : 0;
    const mapY = landscape ? 0 : panelH;
    const mapW = p.width - mapX;
    const mapH = p.height - mapY;
    const cx = mapX + mapW / 2;
    const cy = mapY + mapH / 2;
    G.size = Math.min((mapW * 0.9) / ((2 * G.radius + 1) * Math.sqrt(3)), (mapH * 0.85) / (3 * G.radius + 2));

    // Panel blocks, stacked top to bottom: quota, yield held, stats, and the End turn button.
    const pad = 12;
    const bx = pad;
    const bw = panelW - 2 * pad;
    const quotaY = pad;
    const yieldY = quotaY + 70 + 10;
    const statsY = yieldY + 84 + 10;
    const buttonY = statsY + 56 + 10;
    const buttonH = 52;
    const net = G.yieldPerTurn - G.population;

    // Input: poll the pointer and act only on the frame it goes down.
    const justPressed = p.mouseIsPressed && !G.wasPressed;
    G.wasPressed = p.mouseIsPressed;
    const overButton = p.mouseX >= bx && p.mouseX <= bx + bw && p.mouseY >= buttonY && p.mouseY <= buttonY + buttonH;
    const overMap = p.mouseX >= mapX && p.mouseY >= mapY;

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
    const hovered = overMap ? G.tiles.findIndex((t) => t.q === rq && t.r === rr) : -1;

    // Update.
    if (justPressed && G.phase !== "play") {
      // Any tap dismisses the round result: a met quota is paid and the surplus carries over; a miss restarts.
      if (G.phase === "met") {
        G.pool -= G.quota;
        G.round += 1;
      } else {
        G.round = 1;
        G.pool = G.startPool;
        G.selected = -1;
        for (const t of G.tiles) t.settled = false;
      }
      G.turn = 1;
      G.phase = "play";
    } else if (justPressed && overButton) {
      G.pool += net;
      if (G.turn < G.turnsPerRound) G.turn += 1;
      else G.phase = G.pool >= G.quota ? "met" : "missed";
    } else if (justPressed && hovered >= 0) {
      // Tap a hex to select it; tap the selected hex again to toggle a settlement.
      if (hovered === G.selected) G.tiles[hovered].settled = !G.tiles[hovered].settled;
      G.selected = hovered;
    }

    // Draw the map.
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
    p.textSize(14);
    p.textAlign(p.LEFT, p.TOP);
    p.text(s ? `Hex (${s.q}, ${s.r})${s.settled ? ": settlement" : ""}` : "Tap a hex.", mapX + 12, mapY + 10);
    p.fill(120);
    p.textSize(11);
    p.textAlign(p.RIGHT, p.BOTTOM);
    p.text(`build ${BUILD_ID}`, p.width - 8, p.height - 6);

    // Draw the panel.
    p.fill(32, 40, 54);
    p.rect(0, 0, panelW, panelH);

    // Quota block: the round's target, the most important number, with a red accent as in Balatro's blind.
    p.fill(18, 24, 34);
    p.rect(bx, quotaY, bw, 70, 10);
    p.fill(222, 76, 60);
    p.rect(bx, quotaY, 6, 70, 10, 0, 0, 10);
    p.fill(170);
    p.textSize(13);
    p.textAlign(p.LEFT, p.TOP);
    p.text(`ROUND ${G.round} QUOTA`, bx + 16, quotaY + 10);
    p.fill(240, 96, 78);
    p.textSize(32);
    p.text(`${G.quota}`, bx + 16, quotaY + 28);
    p.fill(170);
    p.textSize(13);
    p.textAlign(p.RIGHT, p.BASELINE);
    p.text(`hold by end of turn ${G.turnsPerRound}`, bx + bw - 12, quotaY + 56);

    // Yield block: the yield held against the quota, with income per turn and a progress bar.
    const met = G.pool >= G.quota;
    p.fill(18, 24, 34);
    p.rect(bx, yieldY, bw, 84, 10);
    p.fill(170);
    p.textSize(13);
    p.textAlign(p.LEFT, p.TOP);
    p.text("YIELD HELD", bx + 16, yieldY + 10);
    p.textAlign(p.RIGHT, p.TOP);
    if (met) p.fill(110, 210, 130);
    else p.fill(240, 140, 120);
    p.text(met ? "Quota met" : `${G.quota - G.pool} short`, bx + bw - 12, yieldY + 10);
    p.fill(90, 170, 250);
    p.textSize(32);
    p.textAlign(p.LEFT, p.TOP);
    p.text(`${G.pool}`, bx + 16, yieldY + 28);
    p.fill(110, 210, 130);
    p.textSize(16);
    p.textAlign(p.RIGHT, p.BASELINE);
    p.text(`${net >= 0 ? "+" : ""}${net} per turn`, bx + bw - 12, yieldY + 56);
    p.fill(45, 55, 72);
    p.rect(bx + 16, yieldY + 66, bw - 28, 8, 4);
    if (met) p.fill(110, 210, 130);
    else p.fill(90, 170, 250);
    p.rect(bx + 16, yieldY + 66, (bw - 28) * Math.max(0, Math.min(1, G.pool / G.quota)), 8, 4);

    // Stats row: turn, round, and ante.
    const cellW = (bw - 16) / 3;
    const cells = [
      ["TURN", `${G.turn}/${G.turnsPerRound}`],
      ["ROUND", `${G.round}`],
      ["ANTE", `${G.ante}`],
    ];
    for (let i = 0; i < cells.length; i++) {
      const x = bx + i * (cellW + 8);
      p.fill(18, 24, 34);
      p.rect(x, statsY, cellW, 56, 10);
      p.fill(170);
      p.textSize(12);
      p.textAlign(p.CENTER, p.TOP);
      p.text(cells[i][0], x + cellW / 2, statsY + 8);
      p.fill(235);
      p.textSize(22);
      p.text(cells[i][1], x + cellW / 2, statsY + 24);
    }

    // End turn button: a large touch target that previews the change it makes and darkens while pressed.
    const enabled = G.phase === "play";
    if (!enabled) p.fill(60, 66, 78);
    else if (overButton && p.mouseIsPressed) p.fill(36, 92, 170);
    else p.fill(52, 120, 210);
    p.rect(bx, buttonY, bw, buttonH, 10);
    p.fill(enabled ? 255 : 150);
    p.textSize(20);
    p.textAlign(p.CENTER, p.CENTER);
    p.text(`End turn  ${net >= 0 ? "+" : ""}${net}`, bx + bw / 2, buttonY + buttonH / 2);

    // Round result: dim the screen and state the outcome in words as well as colour.
    if (G.phase !== "play") {
      const w = Math.min(320, p.width - 40);
      const x = (p.width - w) / 2;
      const y = p.height / 2 - 75;
      p.fill(0, 0, 0, 150);
      p.rect(0, 0, p.width, p.height);
      p.fill(32, 40, 54);
      p.rect(x, y, w, 150, 12);
      p.textAlign(p.CENTER, p.TOP);
      if (G.phase === "met") p.fill(110, 210, 130);
      else p.fill(240, 96, 78);
      p.textSize(24);
      p.text(G.phase === "met" ? "Quota met" : "Quota missed", x + w / 2, y + 20);
      p.fill(225);
      p.textSize(15);
      p.text(`Held ${G.pool} of ${G.quota}.`, x + w / 2, y + 60);
      p.text(G.phase === "met" ? `Surplus ${G.pool - G.quota} carries over.` : "The game is over.", x + w / 2, y + 82);
      p.fill(150);
      p.textSize(13);
      p.text(G.phase === "met" ? "Tap to continue" : "Tap to restart", x + w / 2, y + 116);
    }
  };
});
