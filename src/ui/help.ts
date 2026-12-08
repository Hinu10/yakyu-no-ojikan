// まず投げる・打つ操作を案内し、細かい操作は必要なときに開けるようにする。
export const HELP_HTML = `
<h2>遊び方</h2>
<div class="help-grid">
  <section><h3>投げる</h3>
    <p>本塁をタップ・クリックして狙い、「投げる」を押します。</p></section>
  <section><h3>打つ</h3>
    <p>ボールが本塁に近づいたら「打つ」を押します。ボタン下のゲージもタイミングの目安です。</p></section>
</div>
<p><kbd>Space</kbd> でも投げる・打つができます。守備と走塁は最初は自動です。</p>
<p>球種・強振・バントなどは、試合中の「作戦」から選べます。</p>
<details class="help-shortcuts">
  <summary>くわしい操作・ショートカット</summary>
  <div class="help-grid">
    <section><h3>投球・打撃</h3>
      <p>方向キー / <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> で狙いを動かします。標準打撃では左のパッドでもカーソルを動かせます。</p>
      <p><kbd>Q</kbd><kbd>E</kbd> で立ち位置、<kbd>L</kbd> で球種・強振、<kbd>K</kbd> でバント。投手はマウンド上をドラッグしても動かせます。</p>
      <p><kbd>R</kbd> で盗塁・牽制。<kbd>K</kbd> を2回押すと申告敬遠です。</p></section>
    <section><h3>手動守備・走塁</h3>
      <p>守備は方向キーか左のパッドで移動。ボールを持ったら塁のボタンを押して送球します。</p>
      <p><kbd>Space</kbd>＋方向キーでも送球できます。上が二塁、右が一塁、左が三塁、下が本塁です。<kbd>K</kbd> でダイブ、<kbd>L</kbd> で野手切替。</p>
      <p>走塁は <kbd>Space</kbd> で進塁、<kbd>K</kbd> で帰塁、<kbd>L</kbd> で走者切替。<kbd>J</kbd> は <kbd>Space</kbd> と同じ操作です。</p></section>
    <section><h3>試合中</h3>
      <p><kbd>Esc</kbd> でポーズ、<kbd>C</kbd> でカメラ、<kbd>Tab</kbd> でモード切替。</p>
      <p>監督モードでは <kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> で方針を変更。自動モードでは <kbd>F</kbd> で早送りします。</p>
      <p>ゲームパッドは A で投げる・打つ、B で副操作、X で切替、Y で盗塁・牽制、スタートでポーズ。LB/RB で立ち位置を調整できます。</p></section>
  </div>
</details>
`;
