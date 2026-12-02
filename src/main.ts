import p5 from "p5";

declare const BUILD_ID: string;

// Card definitions. Playing a card pays its cost from the global pool immediately.
const CARDS: Record<string, { cost: number; text: string }> = {
  Farm: { cost: 1, text: "+1 yield per turn" },
};

// The whole game lives in this one object; every frame reads input, updates it, and draws it.
// Economy values are placeholders from the opening example in the notes: the pool starts at 10,
// and the capital starts with population 5 and a base yield of 10; the quota of 30 makes idling fail.
const G = {
  radius: 3,
  size: 30,
  tiles: [] as { q: number; r: number }[],
  selected: -1,
  wasPressed: false,
  phase: "found" as "found" | "play" | "met" | "missed",
  ante: 1,
  round: 1,
  turn: 1,
  turnsPerRound: 3,
  quota: 30,
  startPool: 10,
  pool: 10,
  // The capital, once founded; assumed to be a farming town for now.
  capital: null as null | {
    tile: number;
    type: string;
    population: number;
    baseYield: number;
    farms: number;
    drawPile: string[];
    hand: string[];
    discard: string[];
  },
  needDraw: false,
};

for (let q = -G.radius; q <= G.radius; q++) {
  for (let r = -G.radius; r <= G.radius; r++) {
    if (Math.abs(q + r) <= G.radius) G.tiles.push({ q, r });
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
    const c = G.capital;
    const yieldPerTurn = c ? c.baseYield + c.farms : 0;
    const net = c ? yieldPerTurn - c.population : 0;

    // Layout: a side panel in landscape, as in Balatro, and a top panel in portrait.
    // The hand sits along the bottom of the remaining area, and the map gets the rest.
    const landscape = p.width > p.height;
    const panelW = landscape ? Math.min(320, p.width * 0.4) : p.width;
    const panelH = landscape ? p.height : 316;
    const mapX = landscape ? panelW : 0;
    const mapY = landscape ? 0 : panelH;
    const mapW = p.width - mapX;
    const handH = 128;
    const handY = p.height - handH;
    const mapH = handY - mapY;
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

    // Hand layout: cards side by side, centred, shrinking when the hand is large.
    const handSize = c ? c.hand.length : 0;
    const gap = 8;
    const cardH = 104;
    const cardW = Math.min(80, (mapW - 24 - (handSize - 1) * gap) / Math.max(1, handSize));
    const cardsX = mapX + (mapW - (handSize * cardW + (handSize - 1) * gap)) / 2;
    const cardsY = handY + 8;

    // Input: poll the pointer and act only on the frame it goes down.
    const justPressed = p.mouseIsPressed && !G.wasPressed;
    G.wasPressed = p.mouseIsPressed;
    const overButton = p.mouseX >= bx && p.mouseX <= bx + bw && p.mouseY >= buttonY && p.mouseY <= buttonY + buttonH;
    const overMap = p.mouseX >= mapX && p.mouseY >= mapY && p.mouseY < handY;
    let overCard = -1;
    for (let i = 0; i < handSize; i++) {
      const x = cardsX + i * (cardW + gap);
      if (p.mouseX >= x && p.mouseX <= x + cardW && p.mouseY >= cardsY && p.mouseY <= cardsY + cardH) overCard = i;
    }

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
    if (justPressed && (G.phase === "met" || G.phase === "missed")) {
      if (G.phase === "met" && c) {
        // The quota is paid and the surplus carries over; excess yield grows the population by 1.
        G.pool -= G.quota;
        if (net > 0) c.population += 1;
        G.round += 1;
        G.turn = 1;
        G.needDraw = true;
        G.phase = "play";
      } else {
        G.capital = null;
        G.pool = G.startPool;
        G.round = 1;
        G.turn = 1;
        G.selected = -1;
        G.phase = "found";
      }
    } else if (justPressed && G.phase === "found" && hovered >= 0) {
      // Found the capital on the chosen tile; its deck starts in the discard pile and is shuffled on the first draw.
      G.capital = {
        tile: hovered,
        type: "Farming town",
        population: 5,
        baseYield: 10,
        farms: 0,
        drawPile: [],
        hand: [],
        discard: Array(10).fill("Farm"),
      };
      G.selected = hovered;
      G.phase = "play";
      G.needDraw = true;
    } else if (justPressed && G.phase === "play" && c && overButton) {
      G.pool += net;
      c.discard.push(...c.hand);
      c.hand = [];
      if (G.turn < G.turnsPerRound) {
        G.turn += 1;
        G.needDraw = true;
      } else {
        G.phase = G.pool >= G.quota ? "met" : "missed";
      }
    } else if (justPressed && G.phase === "play" && c && overCard >= 0) {
      const name = c.hand[overCard];
      G.pool -= CARDS[name].cost;
      if (name === "Farm") c.farms += 1;
      c.hand.splice(overCard, 1);
      c.discard.push(name);
    } else if (justPressed && hovered >= 0) {
      G.selected = hovered;
    }

    // Draw a hand: one card per unit of population, reshuffling the discard pile when the draw pile runs out.
    const d = G.capital;
    if (d && G.needDraw) {
      G.needDraw = false;
      for (let i = 0; i < d.population; i++) {
        if (d.drawPile.length === 0) {
          d.drawPile = d.discard;
          d.discard = [];
          for (let j = d.drawPile.length - 1; j > 0; j--) {
            const k = Math.floor(Math.random() * (j + 1));
            [d.drawPile[j], d.drawPile[k]] = [d.drawPile[k], d.drawPile[j]];
          }
        }
        const card = d.drawPile.pop();
        if (card) d.hand.push(card);
      }
    }

    // Draw the map.
    p.background(24, 32, 42);
    p.stroke(30);
    p.strokeWeight(1);
    for (let i = 0; i < G.tiles.length; i++) {
      const t = G.tiles[i];
      const x = cx + G.size * Math.sqrt(3) * (t.q + t.r / 2);
      const y = cy + G.size * 1.5 * t.r;
      if (d && i === d.tile) p.fill(205, 160, 70);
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

    // The capital: a house marker on its hex and a label with its population and yield per turn.
    if (d) {
      const t = G.tiles[d.tile];
      const x = cx + G.size * Math.sqrt(3) * (t.q + t.r / 2);
      const y = cy + G.size * 1.5 * t.r;
      p.noStroke();
      p.fill(70, 45, 20);
      p.rect(x - 7, y - 2, 14, 10);
      p.triangle(x - 10, y - 2, x + 10, y - 2, x, y - 12);
      const lw = 112;
      const lh = 38;
      const above = y - G.size - lh - 4;
      const ly = above >= mapY + 4 ? above : y + G.size + 4;
      p.fill(18, 24, 34, 235);
      p.rect(x - lw / 2, ly, lw, lh, 6);
      p.textAlign(p.CENTER, p.TOP);
      p.textSize(12);
      p.fill(225);
      p.text(`Pop ${d.population}`, x, ly + 4);
      p.fill(110, 210, 130);
      p.text(`Yield ${yieldPerTurn} per turn`, x, ly + 20);
    }

    p.noStroke();
    p.fill(225);
    p.textSize(14);
    p.textAlign(p.LEFT, p.TOP);
    let info = "Choose a tile for your capital.";
    if (d && G.selected === d.tile) info = "Capital: farming town";
    else if (s) info = `Hex (${s.q}, ${s.r})`;
    p.text(info, mapX + 12, mapY + 10);

    // Draw the hand area, laid out again because this frame's update may have changed the hand.
    const shownSize = d ? d.hand.length : 0;
    const shownW = Math.min(80, (mapW - 24 - (shownSize - 1) * gap) / Math.max(1, shownSize));
    const shownX = mapX + (mapW - (shownSize * shownW + (shownSize - 1) * gap)) / 2;
    p.fill(19, 26, 36);
    p.rect(mapX, handY, mapW, handH);
    p.textAlign(p.CENTER, p.CENTER);
    p.textSize(14);
    p.fill(170);
    if (G.phase === "found") p.text("Tap a tile to found your capital, a farming town.", mapX + mapW / 2, handY + handH / 2);
    else if (d && shownSize === 0) p.text("No cards left this turn.", mapX + mapW / 2, handY + handH / 2);
    for (let i = 0; i < shownSize; i++) {
      const name = d ? d.hand[i] : "";
      const x = shownX + i * (shownW + gap);
      // Lift the card under the pointer, and more while it is pressed.
      const y = cardsY + (i === overCard ? (p.mouseIsPressed ? -10 : -5) : 0);
      p.fill(238, 228, 204);
      p.rect(x, y, shownW, cardH, 8);
      p.fill(230, 180, 60);
      p.circle(x + 14, y + 14, 22);
      p.fill(40);
      p.textSize(13);
      p.textAlign(p.CENTER, p.CENTER);
      p.text(`${CARDS[name].cost}`, x + 14, y + 14);
      p.textSize(15);
      p.text(name, x + shownW / 2, y + 40);
      p.fill(80);
      p.textSize(11);
      p.textAlign(p.CENTER, p.TOP);
      p.text(CARDS[name].text, x + 6, y + 58, shownW - 12, cardH - 62);
    }
    p.fill(120);
    p.textSize(11);
    p.textAlign(p.LEFT, p.BOTTOM);
    p.text(`build ${BUILD_ID}`, mapX + 10, p.height - 4);
    if (d) {
      p.textAlign(p.RIGHT, p.BOTTOM);
      p.fill(160);
      p.text(`Deck ${d.drawPile.length}  Discard ${d.discard.length}`, p.width - 10, p.height - 4);
    }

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

    // Yield block: the yield held against the quota, with net income per turn and a progress bar.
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

    // End turn button: a large touch target that previews its effect and darkens while pressed.
    const enabled = G.phase === "play";
    if (!enabled) p.fill(60, 66, 78);
    else if (overButton && p.mouseIsPressed) p.fill(36, 92, 170);
    else p.fill(52, 120, 210);
    p.rect(bx, buttonY, bw, buttonH, 10);
    p.fill(enabled ? 255 : 150);
    p.textSize(20);
    p.textAlign(p.CENTER, p.CENTER);
    p.text(G.phase === "found" ? "Choose a tile first" : `End turn  ${net >= 0 ? "+" : ""}${net}`, bx + bw / 2, buttonY + buttonH / 2);

    // Round result: dim the screen and state the outcome in words as well as colour.
    if (G.phase === "met" || G.phase === "missed") {
      const w = Math.min(320, p.width - 40);
      const h = 166;
      const x = (p.width - w) / 2;
      const y = p.height / 2 - h / 2;
      p.fill(0, 0, 0, 150);
      p.rect(0, 0, p.width, p.height);
      p.fill(32, 40, 54);
      p.rect(x, y, w, h, 12);
      p.textAlign(p.CENTER, p.TOP);
      if (G.phase === "met") p.fill(110, 210, 130);
      else p.fill(240, 96, 78);
      p.textSize(24);
      p.text(G.phase === "met" ? "Quota met" : "Quota missed", x + w / 2, y + 18);
      p.fill(225);
      p.textSize(15);
      p.text(`Held ${G.pool} of ${G.quota}.`, x + w / 2, y + 56);
      if (G.phase === "met" && d) {
        p.text(`Surplus ${G.pool - G.quota} carries over.`, x + w / 2, y + 78);
        p.text(net > 0 ? `Population grows to ${d.population + 1}.` : "No excess yield, so no growth.", x + w / 2, y + 100);
      } else {
        p.text("The game is over.", x + w / 2, y + 78);
      }
      p.fill(150);
      p.textSize(13);
      p.text(G.phase === "met" ? "Tap to continue" : "Tap to restart", x + w / 2, y + 136);
    }
  };
});
