// 出牌执行策略：使用策略/命令式分发，便于扩展牌型且保持解耦
export class PlayActionStrategyRegistry {
  constructor(game) {
    this.game = game;
    this.handlers = {
      single: this._handleSingle.bind(this),
      pair: this._handlePair.bind(this),
      straight: this._handleStraight.bind(this),
      triple: this._handleCombo.bind(this),
      bomb: this._handleCombo.bind(this),
    };
  }

  process(action) {
    if (!action) return "skip";
    const snake = this._findSnake(action.playerId);
    if (!snake || !snake.alive) {
      return "skip";
    }
    const cards = Array.isArray(action.cards) ? action.cards : [];
    const handler = this.handlers[action.playType] || this._handleUnknown.bind(this);
    return handler({ action, snake, cards });
  }

  _findSnake(playerId) {
    if (!this.game || !Array.isArray(this.game.snakes)) return null;
    return this.game.snakes.find((s) => s && s.id === playerId);
  }

  _handleSingle(ctx) {
    const { snake, cards } = ctx;
    if (cards[0]) {
      this.game._playSingleCardEffect(snake, cards[0]);
    }
    return "done";
  }

  _handlePair(ctx) {
    const { snake, cards } = ctx;
    this.game._playPairEffect(snake, cards);
    return "done";
  }

  _handleStraight(ctx) {
    const { snake, cards } = ctx;
    this.game._playStraightEffect(snake, cards);
    // 顺子是跨多帧技能（跑马灯 + 抽牌 UI），需要等技能 complete 才算结算完成
    return "pending";
  }

  _handleCombo(ctx) {
    const { action, snake, cards } = ctx;
    this.game._playComboEffect(snake, cards, action.playType);

    // 飞机/炸弹会进入动画与 UI 阶段，必须等 finish/complete 才算结算完成
    if (action.playType === "triple" || action.playType === "bomb") {
      return "pending";
    }

    return "done";
  }

  _handleUnknown() {
    return "done";
  }
}
