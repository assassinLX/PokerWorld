// 音频管理
export class AudioManager {
  constructor() {
    this.bgm = null;
    this.eatSound = null;
    this.gameOverSound = null;
    this.explosionSound = null;
    this.bgmEnabled = false;
    this.loaded = false;
    this._init();
  }

  _createAudio(src, { loop = false, volume = 1 } = {}) {
    const audio = new Audio(src);
    audio.loop = loop;
    audio.volume = volume;
    return audio;
  }

  _init() {
    this.bgm = this._createAudio(
      "https://files.freemusicarchive.org/storage-freemusicarchive-org/music/no_curator/Komiku/Its_time_for_adventure/Komiku_-_04_-_Friends_With_Dog.mp3",
      { loop: true, volume: 0.5 }
    );

    this.eatSound = this._createAudio(
      "https://cdn.pixabay.com/download/audio/2022/03/15/audio_5e32b6b6dd.mp3?filename=arcade-bleep-sound-21839.mp3",
      { loop: false, volume: 0.6 }
    );

    this.gameOverSound = this._createAudio(
      "https://cdn.pixabay.com/download/audio/2022/03/10/audio_5ba2b4cc6a.mp3?filename=negative-beeps-6008.mp3",
      { loop: false, volume: 0.7 }
    );

    // 使用游戏结束音效模拟爆炸音效
    this.explosionSound = this.gameOverSound;

    this.loaded = true;
  }

  toggleBgm() {
    if (!this.loaded) return;
    this.bgmEnabled = !this.bgmEnabled;
    if (this.bgmEnabled) {
      this.bgm
        .play()
        .catch(() => {
          // 浏览器未授权自动播放时忽略
        });
    } else {
      this.bgm.pause();
    }
    return this.bgmEnabled;
  }

  stopBgm() {
    if (!this.bgm) return;
    this.bgm.pause();
    this.bgm.currentTime = 0;
  }

  playEat() {
    if (!this.loaded || !this.eatSound) return;
    this.eatSound.currentTime = 0;
    this.eatSound.play().catch(() => {});
  }

  playGameOver() {
    if (!this.loaded || !this.gameOverSound) return;
    this.gameOverSound.currentTime = 0;
    this.gameOverSound.play().catch(() => {});
  }

  playExplosion() {
    if (!this.loaded || !this.explosionSound) return;
    this.explosionSound.currentTime = 0;
    this.explosionSound.play().catch(() => {});
  }
}
