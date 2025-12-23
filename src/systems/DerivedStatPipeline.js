// 派生属性计算管线：链式步骤，保证血量/速度/蛇身同步且可扩展
import { getCardValue } from "../core/constants.js";

export class DerivedStatPipeline {
  constructor(game) {
    this.game = game;
    this.steps = [
      this._ensureBaseHp,
      this._applyHeartHp,
      this._applyClubBuff,
      this._applySpeedPenalty,
      this._syncBodyLength,
    ];
  }

  run(snake, heartHeal = 0) {
    if (!snake) return;
    const ctx = { heartHeal };
    for (const step of this.steps) {
      step.call(this, snake, ctx);
    }
  }

  _ensureBaseHp(snake) {
    if (typeof snake.baseMaxHp !== "number") {
      snake.baseMaxHp = snake.maxHp ?? 50;
    }
    if (typeof snake.hp !== "number") {
      snake.hp = snake.maxHp ?? snake.baseMaxHp ?? 50;
    }
  }

  _applyHeartHp(snake, ctx) {
    const hearts = snake.hand ? snake.hand.filter((c) => c.suit === "♥") : [];
    const heartHpBonus = hearts.reduce((sum, c) => sum + getCardValue(c.rank), 0);
    const baseMax = snake.baseMaxHp ?? 50;
    const newMaxHp = baseMax + heartHpBonus;

    let hp = snake.hp;
    if (hp > newMaxHp) hp = newMaxHp;
    if (ctx.heartHeal > 0) {
      hp = Math.min(hp + ctx.heartHeal, newMaxHp);
    }

    snake.maxHp = newMaxHp;
    snake.hp = hp;
  }

  _applyClubBuff(snake) {
    let bestBuff = 0;
    let bestName = "";
    if (snake.hand && snake.hand.length > 0) {
      const tempSnake = {
        hand: snake.hand.slice(),
        speedPenalty: snake.speedPenalty ?? 0,
        speedBuff: snake.speedBuff ?? 0,
        activeBuffName: snake.activeBuffName,
        activeBuffValue: snake.activeBuffValue,
      };
      this.game._tryApplyClubCombos(tempSnake);
      if (tempSnake.speedBuff && tempSnake.speedBuff > 0) {
        bestBuff = tempSnake.speedBuff;
        bestName = tempSnake.activeBuffName || "速度加成";
      }
    }
    snake.speedBuff = bestBuff;
    snake.activeBuffName = bestName;
    snake.activeBuffValue = bestBuff;
  }

  _applySpeedPenalty(snake) {
    const nonClubCardsCount = snake.hand
      ? snake.hand.filter((c) => c.suit !== "♣").length
      : 0;
    const manual = snake.manualPenalty ?? 0;
    const totalPenalty = nonClubCardsCount + manual;
    snake.speedPenalty = totalPenalty > 0 ? totalPenalty : 0;
    snake.rawDrawPenalty = nonClubCardsCount;
  }

  _syncBodyLength(snake) {
    if (!Array.isArray(snake.segments) || !Array.isArray(snake.hand)) return;
    const targetLength = snake.hand.length + 1;

    if (snake.segments.length === 0) {
      snake.segments.push({ x: 0, y: 0 });
    }

    const currentLength = snake.segments.length;

    if (currentLength > targetLength) {
      const diff = currentLength - targetLength;
      for (let i = 0; i < diff; i++) {
        if (snake.segments.length > 1) {
          snake.segments.pop();
        }
      }
    } else if (currentLength < targetLength) {
      const diff = targetLength - currentLength;
      const tail = snake.segments[snake.segments.length - 1];
      if (tail) {
        for (let i = 0; i < diff; i++) {
          snake.segments.push({ x: tail.x, y: tail.y });
        }
      }
    }
  }
}
