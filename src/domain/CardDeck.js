import { RANKS, SUITS } from "../core/constants.js";

export class CardDeck {
  constructor(deckCount = 1) {
    this.deckCount = deckCount; // 牌库副数
    this.reset();
  }

  reset() {
    this.cards = [];
    // 根据配置的副数生成多副扑克牌
    for (let d = 0; d < this.deckCount; d++) {
      for (const suit of SUITS) {
        for (const rank of RANKS) {
          this.cards.push({
            suit: suit.symbol,
            rank,
            suitName: suit.name,
          });
        }
      }
    }
    // 洗牌
    for (let i = this.cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.cards[i], this.cards[j]] = [this.cards[j], this.cards[i]];
    }
    this.drawn = [];
  }

  draw() {
    // 牌库的牌抽完后，自动重置为初始配置的副数
    if (!this.cards || this.cards.length === 0) {
      this.reset();
    }

    if (!this.cards || this.cards.length === 0) {
      return null;
    }

    const card = this.cards.pop();
    this.drawn.push(card);
    return card;
  }

  getDrawn() {
    return this.drawn.slice();
  }
}
