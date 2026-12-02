import p5 from "p5";

declare const BUILD_ID: string;

// Card definitions. Playing a card pays its cost from the global pool immediately.
const CARDS: Record<string, { cost: number; short: string; text: string }> = {
  Farm: { cost: 1, short: "+1 yield per turn", text: "+1 yield per turn. Develops a free plain or lake tile next to this settlement." },
  House: { cost: 2, short: "+1 population", text: "+1 population now: one more card each turn, and one more yield consumed each turn." },
  Harvest: { cost: 0, short: "+3 yield now", text: "+3 yield to the pool now." },
  Granary: { cost: 3, short: "Growth +2", text: "Permanent: population grows by 2 instead of 1 at the end of a round. One per settlement." },
  Mill: { cost: 4, short: "+1 per 3 Farms", text: "Permanent: +1 yield per turn for every 3 Farms in this settlement." },
  Road: { cost: 2, short: "+1 per link", text: "Permanent: +1 yield per turn for each other settlement it connects to." },
  "Crop Rotation": { cost: 0, short: "Swap 2 cards", text: "Swap up to 2 cards in your hand for new draws." },
};

// The farming town's starting deck; the counts are placeholders.
const START_DECK = ["Farm", "Farm", "Farm", "Farm", "Farm", "House", "House", "Harvest", "Harvest", "Granary", "Mill", "Road", "Crop Rotation"];

const TERRAIN_COLORS: Record<string, number[]> = {
  plain: [112, 150, 80],
  lake: [70, 125, 180],
  forest: [42, 84, 56],
  mountain: [118, 112, 106],
};

const DIRECTIONS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

// The whole game lives in this one object; every frame reads input, updates it, and draws it.
// Economy values are placeholders from the opening example in the notes: the pool starts at 10,
// and the capital starts with population 5 and a base yield of 10; the quota of 30 makes idling fail.
const G = {
  radius: 3,
  size: 30,
  tiles: [] as { q: number; r: number; terrain: string; farm: boolean }[],
  selected: -1,
  picked: -1,
  swaps: 0,
  drawCount: 0,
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
    population: number;
    baseYield: number;
    mills: number;
    granary: boolean;
    roads: number;
    drawPile: string[];
    hand: string[];
    discard: string[];
  },
};

for (let q = -G.radius; q <= G.radius; q++) {
  for (let r = -G.radius; r <= G.radius; r++) {
    if (Math.abs(q + r) > G.radius) continue;
    const roll = Math.random();
    const terrain = roll < 0.5 ? "plain" : roll < 0.62 ? "lake" : roll < 0.82 ? "forest" : "mountain";
    G.tiles.push({ q, r, terrain, farm: false });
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
    const farms = G.tiles.filter((t) => t.farm).length;
    const otherSettlements = 0; // Only the capital exists so far.
    const yieldPerTurn = c ? c.baseYield + farms + c.mills * Math.floor(farms / 3) + c.roads * otherSettlements : 0;
    const net = c ? yieldPerTurn - c.population : 0;
    const growth = c && c.granary ? 2 : 1;

    // Free farmland: plain or lake tiles next to the capital that have no Farm yet.
    const freeFarmland: number[] = [];
    if (c) {
      for (const [dq, dr] of DIRECTIONS) {
        const i = G.tiles.findIndex((t) => t.q === G.tiles[c.tile].q + dq && t.r === G.tiles[c.tile].r + dr);
        if (i >= 0 && !G.tiles[i].farm && (G.tiles[i].terrain === "plain" || G.tiles[i].terrain === "lake")) freeFarmland.push(i);
      }
    }

    // Why a card cannot be played right now; cards not listed here can always be played.
    const reasons: Record<string, string> = {
      Farm: freeFarmland.length > 0 ? "" : "No free plain or lake tile next to this settlement.",
      Granary: c && c.granary ? "This settlement already has a Granary." : "",
      Road: otherSettlements > 0 ? "" : "No other settlement to connect yet.",
    };

    // Layout: a side panel in landscape, as in Balatro, and a top panel in portrait.
    // The hand sits along the bottom of the remaining area, and the map gets the rest.
    const landscape = p.width > p.height;
    const panelW = landscape ? Math.min(320, p.width * 0.4) : p.width;
    const panelH = landscape ? p.height : 316;
    const mapX = landscape ? panelW : 0;
    const mapY = landscape ? 0 : panelH;
    const mapW = p.width - mapX;
    const handH = 178;
    const handY = p.height - handH;
    // The top 30 pixels of the map area hold the info line, so the hexes sit below it.
    const mapH = handY - mapY - 30;
    const cx = mapX + mapW / 2;
    const cy = mapY + 30 + mapH / 2;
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

    // Hand layout: a details line above the cards, then the cards side by side, shrinking when the hand is large.
    const handSize = c ? c.hand.length : 0;
    const gap = 8;
    const cardH = 110;
    const cardW = Math.min(80, (mapW - 24 - (handSize - 1) * gap) / Math.max(1, handSize));
    const cardsX = mapX + (mapW - (handSize * cardW + (handSize - 1) * gap)) / 2;
    const cardsY = handY + 52;

    // Input: poll the pointer and act only on the frame it goes down.
    const justPressed = p.mouseIsPressed && !G.wasPressed;
    G.wasPressed = p.mouseIsPressed;
    const overButton = p.mouseX >= bx && p.mouseX <= bx + bw && p.mouseY >= buttonY && p.mouseY <= buttonY + buttonH;
    const overMap = p.mouseX >= mapX && p.mouseY >= mapY && p.mouseY < handY;
    let overCard = -1;
    for (let i = 0; i < handSize; i++) {
      const x = cardsX + i * (cardW + gap);
      if (p.mouseX >= x && p.mouseX <= x + cardW && p.mouseY >= cardsY - 12 && p.mouseY <= cardsY + cardH) overCard = i;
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
        // The quota is paid and the surplus carries over; excess yield grows the population and a shortfall shrinks it.
        G.pool -= G.quota;
        if (net > 0) c.population += growth;
        else if (net < 0) c.population = Math.max(1, c.population - 1);
        G.round += 1;
        G.turn = 1;
        G.drawCount = c.population;
        G.phase = "play";
      } else {
        G.capital = null;
        for (const t of G.tiles) t.farm = false;
        G.pool = G.startPool;
        G.round = 1;
        G.turn = 1;
        G.selected = -1;
        G.phase = "found";
      }
      G.picked = -1;
      G.swaps = 0;
    } else if (justPressed && G.phase === "found" && hovered >= 0) {
      // Found the capital on the chosen tile; its deck starts in the discard pile and is shuffled on the first draw.
      G.capital = {
        tile: hovered,
        population: 5,
        baseYield: 10,
        mills: 0,
        granary: false,
        roads: 0,
        drawPile: [],
        hand: [],
        discard: [...START_DECK],
      };
      G.selected = hovered;
      G.phase = "play";
      G.drawCount = 5;
    } else if (justPressed && G.phase === "play" && c && overButton) {
      if (G.swaps > 0) {
        G.swaps = 0;
      } else {
        G.pool += net;
        c.discard.push(...c.hand);
        c.hand = [];
        G.picked = -1;
        if (G.turn < G.turnsPerRound) {
          G.turn += 1;
          G.drawCount = c.population;
        } else {
          G.phase = G.pool >= G.quota ? "met" : "missed";
        }
      }
    } else if (justPressed && G.phase === "play" && c && overCard >= 0) {
      if (G.swaps > 0) {
        // Crop Rotation: discard the tapped card and draw a replacement.
        c.discard.push(...c.hand.splice(overCard, 1));
        G.drawCount += 1;
        G.swaps -= 1;
        G.picked = -1;
      } else if (G.picked !== overCard) {
        // The first tap picks a card and shows its details; a second tap plays it.
        G.picked = overCard;
      } else if (!reasons[c.hand[overCard]]) {
        const name = c.hand[overCard];
        G.pool -= CARDS[name].cost;
        if (name === "Farm") G.tiles[freeFarmland[0]].farm = true;
        if (name === "House") c.population += 1;
        if (name === "Harvest") G.pool += 3;
        if (name === "Granary") c.granary = true;
        if (name === "Mill") c.mills += 1;
        if (name === "Road") c.roads += 1;
        c.hand.splice(overCard, 1);
        c.discard.push(name);
        if (name === "Crop Rotation") G.swaps = Math.min(2, c.hand.length);
        G.picked = -1;
      }
    } else if (justPressed && hovered >= 0) {
      G.selected = hovered;
      G.picked = -1;
    }

    // Draw cards waiting to be drawn, reshuffling the discard pile when the draw pile runs out.
    const d = G.capital;
    if (d && G.drawCount > 0) {
      for (let i = 0; i < G.drawCount; i++) {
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
      G.drawCount = 0;
    }

    // Draw the map: terrain colours, Farms as striped fields, the capital in gold, and the hovered tile brighter.
    p.background(24, 32, 42);
    p.stroke(30);
    p.strokeWeight(1);
    for (let i = 0; i < G.tiles.length; i++) {
      const t = G.tiles[i];
      const x = cx + G.size * Math.sqrt(3) * (t.q + t.r / 2);
      const y = cy + G.size * 1.5 * t.r;
      let col = TERRAIN_COLORS[t.terrain];
      if (t.farm) col = [196, 176, 86];
      if (d && i === d.tile) col = [205, 160, 70];
      const lift = i === hovered ? 25 : 0;
      p.fill(col[0] + lift, col[1] + lift, col[2] + lift);
      p.beginShape();
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 180) * (60 * k - 30);
        p.vertex(x + G.size * Math.cos(a), y + G.size * Math.sin(a));
      }
      p.endShape(p.CLOSE);
      if (t.farm) {
        p.stroke(150, 128, 52);
        for (let k = -1; k <= 1; k++) p.line(x - G.size * 0.5, y + k * G.size * 0.3, x + G.size * 0.5, y + k * G.size * 0.3);
        p.stroke(30);
      }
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
      // Translucent, so the tiles under the label stay visible.
      p.fill(18, 24, 34, 180);
      p.rect(x - lw / 2, ly, lw, lh, 6);
      p.textAlign(p.CENTER, p.TOP);
      p.textSize(12);
      p.fill(225);
      p.text(`Pop ${d.population}`, x, ly + 4);
      p.fill(110, 210, 130);
      p.text(`Yield ${yieldPerTurn} per turn`, x, ly + 20);
    }

    // Map info line: terrain and farmland near the hovered tile while choosing, the selection afterwards.
    p.noStroke();
    p.fill(225);
    p.textSize(14);
    p.textAlign(p.LEFT, p.TOP);
    let info = "Choose a tile for your capital.";
    if (G.phase === "found" && hovered >= 0) {
      const h = G.tiles[hovered];
      let nearby = 0;
      for (const [dq, dr] of DIRECTIONS) {
        const n = G.tiles.find((t) => t.q === h.q + dq && t.r === h.r + dr);
        if (n && (n.terrain === "plain" || n.terrain === "lake")) nearby += 1;
      }
      info = `${h.terrain}: ${nearby} plain or lake tiles next to it`;
    } else if (d && G.selected === d.tile) {
      info = `Capital, farming town: ${freeFarmland.length} free farmland`;
    } else if (s) {
      info = `${s.terrain}${s.farm ? " with a Farm" : ""}`;
    }
    p.text(info, mapX + 12, mapY + 10);

    // Draw the hand area, laid out again because this frame's update may have changed the hand.
    const shownSize = d ? d.hand.length : 0;
    const shownW = Math.min(80, (mapW - 24 - (shownSize - 1) * gap) / Math.max(1, shownSize));
    const shownX = mapX + (mapW - (shownSize * shownW + (shownSize - 1) * gap)) / 2;
    p.fill(19, 26, 36);
    p.rect(mapX, handY, mapW, handH);

    // Details line: what the picked card does, or what to do next.
    let details = "Tap a card to see what it does; tap it again to play it.";
    if (G.phase === "found") details = "Tap a tile to found your capital, a farming town.";
    else if (G.swaps > 0) details = `Crop Rotation: tap up to ${G.swaps} more card${G.swaps > 1 ? "s" : ""} to swap, or press Keep the rest.`;
    else if (d && G.picked >= 0 && G.picked < shownSize) {
      const name = d.hand[G.picked];
      details = `${name}, cost ${CARDS[name].cost}: ${CARDS[name].text} ${reasons[name] ? reasons[name] : "Tap again to play."}`;
    } else if (d && shownSize === 0) details = "No cards left this turn.";
    p.fill(205);
    p.textSize(12);
    p.textAlign(p.LEFT, p.TOP);
    p.text(details, mapX + 12, handY + 6, mapW - 24, 34);

    for (let i = 0; i < shownSize; i++) {
      const name = d ? d.hand[i] : "";
      const blocked = !!reasons[name];
      const x = shownX + i * (shownW + gap);
      // Raise the picked card, and the card under the pointer slightly.
      const y = cardsY + (i === G.picked ? -10 : i === overCard ? -4 : 0);
      if (i === G.picked) {
        p.stroke(255);
        p.strokeWeight(2);
      } else if (G.swaps > 0) {
        p.stroke(90, 170, 250);
        p.strokeWeight(2);
      } else {
        p.noStroke();
      }
      if (blocked) p.fill(150, 146, 138);
      else p.fill(238, 228, 204);
      p.rect(x, y, shownW, cardH, 8);
      p.noStroke();
      p.fill(blocked ? 170 : 230, blocked ? 150 : 180, blocked ? 110 : 60);
      p.circle(x + 14, y + 14, 22);
      p.fill(40);
      p.textSize(13);
      p.textAlign(p.CENTER, p.CENTER);
      p.text(`${CARDS[name].cost}`, x + 14, y + 14);
      p.textAlign(p.CENTER, p.TOP);
      p.text(name, x + 4, y + 30, shownW - 8, 36);
      p.fill(blocked ? 60 : 80);
      p.textSize(11);
      p.text(CARDS[name].short, x + 5, y + 68, shownW - 10, cardH - 72);
    }
    p.noStroke();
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
    if (net >= 0) p.fill(110, 210, 130);
    else p.fill(240, 140, 120);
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
    let label = `End turn  ${net >= 0 ? "+" : ""}${net}`;
    if (G.phase === "found") label = "Choose a tile first";
    else if (G.swaps > 0) label = "Keep the rest";
    p.text(label, bx + bw / 2, buttonY + buttonH / 2);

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
        let change = "No excess yield, so no growth.";
        if (net > 0) change = `Population grows to ${d.population + growth}.`;
        else if (net < 0) change = `Shortfall: population shrinks to ${Math.max(1, d.population - 1)}.`;
        p.text(change, x + w / 2, y + 100);
      } else {
        p.text("The game is over.", x + w / 2, y + 78);
      }
      p.fill(150);
      p.textSize(13);
      p.text(G.phase === "met" ? "Tap to continue" : "Tap to restart", x + w / 2, y + 136);
    }
  };
});
