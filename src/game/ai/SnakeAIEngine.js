import { RANK_VALUES, getCardValue } from "../../core/constants.js";

/**
 * SnakeAIEngine：AI 出牌决策引擎（保守拆分版）
 *
 * 职责：
 * - 只做“给定当前局势，挑选一组最值得出的牌（indices + cards + type）”的计算。
 * - 不直接修改游戏世界（不抽牌、不扣血、不改蛇身、不写 UI）。
 *
 * 保守策略：
 * - 为了最大程度保持行为一致，本引擎的算法来自原 `SnakeGame` 内的 `_ai*` 系列方法。
 * - 需要依赖 `SnakeGame` 的少量“权威规则函数”（例如顺子判定、对子伤害映射、总速度计算），
 *   因此对外提供的方法以 `(game, snake, ...)` 形式接收 `SnakeGame` 实例。
 */
export class SnakeAIEngine {
  /**
   * 估算当前 AI 的整体护盾储备（黑桃/方片重点，其次考虑梅花/红心），用于局势判断。
   *
   * @param {any} snake
   */
  estimateShieldScore(snake) {
    if (!snake || !Array.isArray(snake.hand)) return 0;
    const multipliers = { "♠": 1.8, "♦": 1.5, "♣": 1.2, "♥": 1.0 };
    return snake.hand.reduce((sum, card) => {
      const value = getCardValue(card.rank);
      const mul = multipliers[card.suit] || 1;
      return sum + (value > 0 ? value * mul : 0);
    }, 0);
  }

  /**
   * 估算单张牌作为护盾时的价值（与舍牌策略保持一致的倍率）。
   *
   * @param {any} card
   */
  estimateShieldValue(card) {
    if (!card) return 0;
    const multipliers = { "♠": 1.8, "♦": 1.5, "♣": 1.2, "♥": 1.0 };
    const value = getCardValue(card.rank);
    const mul = multipliers[card.suit] || 1;
    return value > 0 ? value * mul : 0;
  }

  /**
   * 评估当前局势：血量、速度、护盾储备以及与其他玩家的差距，给出 AI 模式。
   *
   * @param {any} game SnakeGame（用于读取 `snakes`、调用 `_getTotalSpeed`）
   * @param {any} snake
   */
  evaluateSituation(game, snake) {
    const maxHp = snake.maxHp > 0 ? snake.maxHp : 1;
    const hpRatio = Math.max(0, Math.min(1, snake.hp / maxHp));
    const totalSpeed = game._getTotalSpeed(snake);
    const shieldScore = this.estimateShieldScore(snake);

    const enemies = game.snakes.filter((s) => s.alive && s.id !== snake.id);
    const enemyCount = enemies.length;
    const maxEnemyHp = enemies.reduce(
      (m, s) => Math.max(m, s.hp != null ? s.hp : 0),
      0
    );
    const hasBehindHp = enemyCount > 0 && snake.hp < maxEnemyHp;

    let mode = "balanced";
    if (hpRatio < 0.25 || (hasBehindHp && hpRatio < 0.4 && shieldScore > 0)) {
      // 明显血量落后且仍有一定护盾储备：进入搏命模式
      mode = "comeback";
    } else if (hpRatio < 0.4 || shieldScore < 10) {
      // 血量偏低或护盾见底：偏向防御，优先保牌
      mode = "defensive";
    } else if (hpRatio > 0.75 && shieldScore > 25 && totalSpeed >= 4) {
      // 状态良好且护盾充足：可以适度激进
      mode = "aggressive";
    }

    return {
      hpRatio,
      totalSpeed,
      shieldScore,
      enemyCount,
      hasBehindHp,
      mode,
    };
  }

  /**
   * 构建一个通用的 AI 组合对象，便于后续统一评分。
   *
   * @param {string} type
   * @param {number} mainRankValue
   * @param {number[]} indices
   * @param {any[]} cards
   */
  buildCombo(type, mainRankValue, indices, cards) {
    const sortedIndices = indices.slice().sort((a, b) => a - b);
    const clonedCards = cards.slice();

    const usesShieldScore = clonedCards.reduce((sum, c) => {
      if (c.suit === "♠" || c.suit === "♦") {
        return sum + this.estimateShieldValue(c);
      }
      return sum;
    }, 0);

    // 统计本组合中可以减少的手牌惩罚数量：
    // 每打出一张非梅花牌，都会减轻速度惩罚
    const nonClubNonFreeCount = clonedCards.reduce((sum, c) => {
      if (c.suit !== "♣") return sum + 1;
      return sum;
    }, 0);

    return {
      type,
      mainRankValue,
      indices: sortedIndices,
      cards: clonedCards,
      usesShieldScore,
      nonClubNonFreeCount,
    };
  }

  /**
   * 枚举 AI 当前手牌中所有“合理”的出牌组合：单张、对子、顺子、飞机、炸弹。
   *
   * 重要保守点：顺子仅考虑“最大连续段”，避免组合数量爆炸（与原实现一致）。
   *
   * @param {any} game SnakeGame（用于调用 `_isValidStraightValues`）
   * @param {any} snake
   */
  enumerateCombos(game, snake) {
    const hand = Array.isArray(snake.hand) ? snake.hand : [];
    const combos = [];
    if (!hand.length) return combos;

    // 1）基于点数聚合：枚举对子、三张（飞机）、四张（炸弹）
    const byRank = new Map();
    hand.forEach((card, index) => {
      if (!byRank.has(card.rank)) {
        byRank.set(card.rank, []);
      }
      byRank.get(card.rank).push({ card, index });
    });

    for (const [rank, entries] of byRank.entries()) {
      const value = getCardValue(rank);
      const allIndices = entries.map((e) => e.index).sort((a, b) => a - b);
      const allCards = allIndices.map((i) => hand[i]);

      if (entries.length >= 4) {
        const bombIndices = allIndices.slice(0, 4);
        const bombCards = bombIndices.map((i) => hand[i]);
        combos.push(this.buildCombo("bomb", value, bombIndices, bombCards));
      }

      if (entries.length >= 3) {
        const tripleIndices = allIndices.slice(0, 3);
        const tripleCards = tripleIndices.map((i) => hand[i]);
        combos.push(this.buildCombo("triple", value, tripleIndices, tripleCards));
      }

      if (entries.length >= 2) {
        const pairIndices = allIndices.slice(0, 2);
        const pairCards = pairIndices.map((i) => hand[i]);
        combos.push(this.buildCombo("pair", value, pairIndices, pairCards));
      }
    }

    // 2）顺子：仅考虑“最大连续段”，避免组合数量爆炸（2 不参与顺子）
    const byValue = new Map(); // 数值 -> { card, index }[]
    hand.forEach((card, index) => {
      const value = getCardValue(card.rank);
      if (!value) return;
      if (!byValue.has(value)) byValue.set(value, []);
      byValue.get(value).push({ card, index });
    });

    const twoValue = RANK_VALUES["2"];
    // 确保过滤掉 2 (15)，以及任何可能等于 15 的值
    const values = Array.from(byValue.keys())
      .filter((v) => v !== twoValue && v !== 15)
      .sort((a, b) => a - b);
    let start = 0;
    while (start < values.length) {
      let end = start;
      while (end + 1 < values.length && values[end + 1] === values[end] + 1) {
        end++;
      }
      const length = end - start + 1;
      if (length >= 3) {
        const seqValues = values.slice(start, end + 1);

        // 双重检查：调用权威顺子判定函数，确保万无一失
        if (!game._isValidStraightValues(seqValues, { minLength: 3, allowTwo: false })) {
          start = end + 1;
          continue;
        }

        const straightEntries = [];
        seqValues.forEach((v) => {
          const options = byValue.get(v) || [];
          // 对于同一点数的多张牌，优先使用护盾价值低的那一张，减少浪费
          let pick = options[0];
          let best = pick ? this.estimateShieldValue(pick.card) : Infinity;
          for (const opt of options) {
            const s = this.estimateShieldValue(opt.card);
            if (s < best) {
              best = s;
              pick = opt;
            }
          }
          if (pick) straightEntries.push(pick);
        });

        if (straightEntries.length >= 3) {
          const straightIndices = straightEntries.map((e) => e.index).sort((a, b) => a - b);
          const straightCards = straightIndices.map((i) => hand[i]);
          combos.push(
            this.buildCombo(
              "straight",
              seqValues[0],
              straightIndices,
              straightCards
            )
          );
        }
      }
      start = end + 1;
    }

    // 3）单张：所有牌都可以作为保底单张，便于在需要时“丢垃圾牌”
    hand.forEach((card, index) => {
      combos.push(this.buildCombo("single", getCardValue(card.rank), [index], [card]));
    });

    return combos;
  }

  /**
   * 估算敌方平均手牌数量，用于评估飞机/炸弹的爆发潜力。
   *
   * @param {any} game SnakeGame（读取 `snakes`）
   * @param {any} snake
   */
  estimateAverageEnemyHandSize(game, snake) {
    const enemies = game.snakes.filter((s) => s.alive && s.id !== snake.id);
    if (!enemies.length) return 1;
    const sum = enemies.reduce((acc, s) => {
      const len = Array.isArray(s.hand) ? s.hand.length : 0;
      return acc + len;
    }, 0);
    const avg = sum / enemies.length;
    return avg > 0 ? avg : 1;
  }

  /**
   * 为每个可行出牌组合打分：越高越优先。
   *
   * @param {any} game SnakeGame（用于 `_mapPairValueToDamage`）
   * @param {any} snake
   * @param {any} combo
   * @param {any} situation
   */
  scoreCombo(game, snake, combo, situation) {
    if (!combo || !combo.cards || !combo.cards.length) return -Infinity;

    const { mode, enemyCount } = situation;
    const victims = Math.max(1, enemyCount);

    // 1）基础攻击收益估算（与实际技能效果大致对应即可）
    let attack = 0;
    if (combo.type === "single") {
      // 单张：仅生成特殊苹果，攻击收益较低
      attack = 2;
    } else if (combo.type === "pair") {
      const rankValue = combo.mainRankValue || getCardValue(combo.cards[0].rank);
      attack = game._mapPairValueToDamage(rankValue) + 1;
    } else if (combo.type === "straight") {
      const values = combo.cards.map((c) => getCardValue(c.rank));
      const sum = values.reduce((s, v) => s + v, 0);
      const laps = combo.cards.length - 2;
      const damagePerLap = Math.round(sum / combo.cards.length);
      attack = laps * damagePerLap * victims;
    } else if (combo.type === "triple") {
      // 飞机：伤害约等于 飞机点数 × 受害者平均手牌数 × 受害人数
      const planeValue = getCardValue(combo.cards[0].rank);
      const avgEnemyHandSize = this.estimateAverageEnemyHandSize(game, snake);
      attack = planeValue * Math.max(1, avgEnemyHandSize) * victims;
    } else if (combo.type === "bomb") {
      // 炸弹：飞机伤害 + 固定两圈顺子伤害（每圈等于飞机点数）
      const planeValue = getCardValue(combo.cards[0].rank);
      const avgEnemyHandSize = this.estimateAverageEnemyHandSize(game, snake);
      const planePart = planeValue * Math.max(1, avgEnemyHandSize) * victims;
      const straightPart = planeValue * 2 * victims;
      attack = planePart + straightPart;
    }

    // 2）速度收益：打掉非梅花牌，可以减轻移动惩罚，提高生存与节奏
    const speedGain = combo.nonClubNonFreeCount || 0;

    // 3）防御成本：
    //   - 护盾损失：黑桃/方片优先，数值高的牌护盾价值更大
    //   - 红心损失：减少未来加血潜力
    //   - 梅花损失：减少未来速度牌型潜力
    let shieldCost = combo.usesShieldScore || 0;
    let heartLoss = 0;
    let clubLoss = 0;
    combo.cards.forEach((c) => {
      const value = getCardValue(c.rank);
      if (c.suit === "♥") heartLoss += value;
      if (c.suit === "♣") clubLoss += value * 0.5;
    });

    // 4）根据不同模式调整权重
    let attackWeight = 1;
    let shieldWeight = 1;
    let speedWeight = 0.8;
    let heartWeight = 0.5;
    let clubWeight = 0.3;

    if (mode === "aggressive") {
      attackWeight = 1.2;
      speedWeight = 1.0;
      shieldWeight = 0.6;
    } else if (mode === "defensive") {
      attackWeight = 0.8;
      shieldWeight = 1.3;
      speedWeight = 0.6;
    } else if (mode === "comeback") {
      attackWeight = 1.5;
      speedWeight = 1.1;
      shieldWeight = 0.7;
    }

    // 5）牌型额外加成：炸弹、飞机、顺子优先级更高
    let patternBonus = 0;
    if (combo.type === "bomb") patternBonus += 20;
    if (combo.type === "triple") patternBonus += 12;
    if (combo.type === "straight") patternBonus += 8;
    if (combo.type === "pair") patternBonus += 4;

    let score =
      attack * attackWeight +
      speedGain * speedWeight +
      patternBonus -
      shieldCost * shieldWeight -
      heartLoss * heartWeight -
      clubLoss * clubWeight;

    // 防御模式：
    //  - 若组合会消耗护盾，且攻击强度不够高（小于 15），直接视为不值得出
    if (mode === "defensive" && combo.usesShieldScore > 0 && attack < 15) {
      return -Infinity;
    }

    // 均衡/激进模式下，避免一下子把护盾消耗殆尽（除非是炸弹/飞机大招）
    if (mode === "balanced" || mode === "aggressive") {
      const shieldRemain = this.estimateShieldScore(snake) - combo.usesShieldScore;
      if (shieldRemain < 5 && combo.type !== "bomb" && combo.type !== "triple") {
        score -= 30;
      }
    }

    // 对于“单张丢垃圾牌”的情况，稍微抬高优先级，方便在牌多时加速
    if (
      combo.type === "single" &&
      combo.nonClubNonFreeCount === 1 &&
      combo.usesShieldScore === 0
    ) {
      score += 5;
    }

    return score;
  }

  /**
   * 选择当前最值得出的组合。
   *
   * 注意：
   * - 本方法不执行出牌、不做校验；只返回一个候选 combo。
   * - 出牌阈值（不同模式下的 threshold）也保持与原实现一致。
   *
   * @param {any} game SnakeGame
   * @param {any} snake
   * @returns {any|null}
   */
  selectBestCombo(game, snake) {
    const situation = this.evaluateSituation(game, snake);
    const combos = this.enumerateCombos(game, snake);
    if (!combos.length) return null;

    let bestCombo = null;
    let bestScore = -Infinity;

    for (const combo of combos) {
      const score = this.scoreCombo(game, snake, combo, situation);
      if (score > bestScore) {
        bestScore = score;
        bestCombo = combo;
      }
    }

    // 设定不同模式下的出牌阈值：
    // - 防御模式：只有当组合价值足够高时才出牌，避免乱花护盾；
    // - 均衡模式：略偏保守；
    // - 激进模式：略微放宽；
    // - 扭转模式：允许为大招付出更大代价，宁可略亏护盾也要争取机会。
    let threshold = -5;
    if (situation.mode === "defensive") threshold = 5;
    if (situation.mode === "balanced") threshold = 0;
    if (situation.mode === "aggressive") threshold = -2;
    if (situation.mode === "comeback") threshold = -20;

    if (!bestCombo || bestScore < threshold) {
      return null;
    }

    return bestCombo;
  }
}
