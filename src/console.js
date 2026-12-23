/**
 * 控制台页面（单文件 HTML）。
 *
 * 移植自 worker.js 的 PAGE，额外加了 MiniMax Code 标签页与设备码登录。
 * 深色 + 柠檬绿配色：一套按钮、一套卡片、一条细线。
 */

const BUILD = '2026-12-23';

const PAGE = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>签到控制台：Trae、WorkBuddy、Qoder、MiniMax Code 每日签到</title>
<meta name="description" content="自托管的每日签到控制台，Trae、WorkBuddy、Qoder、MiniMax Code 四个平台的账号、定时和通知都在这一页管理。">
<meta name="theme-color" content="#f6f7f9">
<meta name="color-scheme" content="light">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Crect width='24' height='24' rx='3' fill='%23dafa9c'/%3E%3Ctext x='12' y='17' text-anchor='middle' font-size='14' font-weight='600' fill='%230f0f0f' font-family='PingFang SC,Microsoft YaHei,sans-serif'%3E%E7%AD%BE%3C/text%3E%3C/svg%3E">
<style>
  :root{
    color-scheme:light;
    /* 配色：浅灰底 + 白卡片 + 柠檬绿强调色 */
    --bg:#f6f7f9;--surface:#ffffff;--ink:#101418;--muted:#5e6a78;
    --accent:#dafa9c;--accent-ink:#101418;--action:#dafa9c;--action-ink:#101418;
    --line:rgba(16,20,24,.10);--line-strong:rgba(16,20,24,.22);
    --action-hover:#c8e684;--action-press:#bcdd76;
    --fill-hover:#eef1f4;--fill-press:#e2e6ea;
    --state-ok:#4c9a4c;--state-warn:#c98a00;--state-bad:#d64545;
    --s-1:4px;--s-2:8px;--s-3:12px;--s-4:16px;--s-5:24px;--s-6:32px;--s-7:48px;--s-8:64px;
    --t-label:13px;--t-small:14px;--t-body:16px;--t-card:18px;--t-h3:24px;
    --r-sm:4px;--r-md:6px;--r-lg:8px;--r-btn:4px;
    --btn-h:44px;--btn-h-sm:36px;
    --gut:80px;
    --ease:cubic-bezier(.2,.8,.2,1);--dur:180ms;
    --m-in:150ms;--m-out:120ms;--m-press:90ms;--m-slide:240ms;--m-ease-io:cubic-bezier(.65,0,.35,1);
    --font-text:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif;
    --font-mono:ui-monospace,"SF Mono",SFMono-Regular,Menlo,Consolas,monospace;
  }
  @media (max-width:1023px){ :root{ --gut:48px } }
  @media (max-width:639px){ :root{ --gut:24px } }

  *,*::before,*::after{box-sizing:border-box}
  html,body{margin:0}
  [hidden]{display:none!important}
  body{background:var(--bg);color:var(--ink);-webkit-font-smoothing:antialiased;
       font:400 var(--t-body)/1.6 var(--font-text)}
  h1,h2,h3,p{margin:0}
  .wrap{max-width:1280px;margin:0 auto;padding:var(--s-6) var(--gut) var(--s-8)}

  .skip-link{position:fixed;left:var(--s-3);top:var(--s-3);z-index:80;padding:10px 14px;border-radius:var(--r-btn);
    background:var(--action);color:var(--action-ink);font-weight:500;text-decoration:none;transform:translateY(-300%)}
  .skip-link:focus{transform:none}

  /* ---------- 按钮：只有一对 ---------- */
  .btn{display:inline-flex;align-items:center;justify-content:center;gap:var(--s-2);height:var(--btn-h);
    padding:0 var(--s-5);border:1px solid transparent;border-radius:var(--r-btn);background:none;color:var(--ink);
    font:500 var(--t-body)/1 var(--font-text);white-space:nowrap;text-decoration:none;cursor:pointer;
    transition:background-color var(--dur) var(--ease),border-color var(--dur) var(--ease),
               color var(--dur) var(--ease),transform var(--m-press) var(--ease)}
  .btn--primary{background:var(--action);color:var(--action-ink)}
  .btn--primary:hover{background:var(--action-hover)}
  .btn--primary:active{background:var(--action-press)}
  .btn--secondary{background:var(--bg);border-color:var(--line-strong);color:var(--ink)}
  .btn--secondary:hover{background:var(--fill-hover);border-color:rgba(16,20,24,.35)}
  .btn--secondary:active{background:var(--fill-press)}
  .btn:active{transform:translateY(1px) scale(.985)}
  @media (hover:hover) and (pointer:fine){ .btn:hover{transform:translateY(-1px)} }
  .btn--sm{height:var(--btn-h-sm);padding:0 var(--s-4);font-size:var(--t-small)}
  .btn:disabled{opacity:.5;cursor:not-allowed;transform:none}
  .btn:focus-visible,.tab:focus-visible,.nv-h input:focus-visible{outline:2px solid var(--action);outline-offset:2px}
  .btn svg{width:16px;height:16px;flex:none;fill:currentColor}
  .row{display:flex;flex-wrap:wrap;align-items:center;gap:var(--s-3)}

  /* ---------- 输入 ---------- */
  input,select{font:inherit;font-size:var(--t-body);height:48px;width:100%;padding:0 var(--s-3);
    border:1px solid var(--line-strong);border-radius:var(--r-sm);background:var(--bg);color:var(--ink);
    outline:none;transition:border-color 140ms var(--ease),box-shadow 140ms var(--ease)}
  input::placeholder{color:var(--muted)}
  input:focus{border-color:var(--action);box-shadow:0 0 0 3px rgba(140,170,70,.30)}
  input:disabled{opacity:.45;cursor:not-allowed}
  .field{display:grid;gap:var(--s-2)}
  .field label{font-size:var(--t-small);font-weight:500}

  /* ---------- 顶栏 ---------- */
  .bar{display:flex;align-items:flex-end;justify-content:space-between;gap:var(--s-5);flex-wrap:wrap;
    padding-bottom:var(--s-5);border-bottom:1px solid var(--line)}
  .brand{display:flex;align-items:center;gap:var(--s-3);min-width:0}
  .mark{display:inline-grid;place-items:center;flex:none;width:28px;height:28px;border-radius:3px;
    background:var(--accent);color:var(--accent-ink);font:500 16px/1 var(--font-text)}
  .brand h1{font:500 var(--t-h3)/1.2 var(--font-text);letter-spacing:-.028em}
  .brand .sub{margin-top:var(--s-1);color:var(--muted);font-size:var(--t-small)}
  .bar-actions{display:flex;align-items:center;gap:var(--s-3);flex-wrap:wrap}
  .stat{color:var(--muted);font-size:var(--t-small);margin-right:var(--s-2)}
  .stat b{color:var(--ink);font-weight:500;font-variant-numeric:tabular-nums}

  /* ---------- 标签页：一个指示块滑动 ---------- */
  .tabs{position:relative;isolation:isolate;display:flex;flex-wrap:wrap;gap:var(--s-2);margin:var(--s-5) 0}
  .tab{position:relative;z-index:1;display:inline-flex;align-items:center;gap:var(--s-2);height:var(--btn-h-sm);
    padding:0 var(--s-4);border:1px solid var(--line);border-radius:var(--r-btn);background:transparent;
    color:var(--muted);font:500 var(--t-small)/1 var(--font-text);cursor:pointer;
    transition:color var(--m-slide) var(--ease),border-color var(--m-out) var(--ease),background-color var(--m-out) var(--ease)}
  .tab:hover{color:var(--ink);border-color:var(--line-strong)}
  .tab[aria-selected="true"]{background:transparent;border-color:transparent;color:var(--bg)}
  .tab b{font-weight:500;font-variant-numeric:tabular-nums;opacity:.75}
  .tab-ind{position:absolute;left:0;top:0;z-index:0;width:var(--w,0px);height:var(--h,0px);
    border-radius:var(--r-btn);background:var(--ink);pointer-events:none;
    transform:translate(var(--x,0px),var(--y,0px)) scale(var(--sx,1),var(--sy,1));transform-origin:0 0;
    transition:transform var(--m-slide) var(--m-ease-io)}
  .tab-ind.is-jump{transition:none}

  /* ---------- 卡片：只有一套 ---------- */
  .cols{display:grid;gap:var(--s-5);grid-template-columns:minmax(0,1fr) minmax(340px,400px);align-items:start}
  .cols--wide>.card:first-child{grid-column:1/-1}
  .card{background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg);padding:var(--s-5);min-width:0}
  .card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:var(--s-3);
    flex-wrap:wrap;margin-bottom:var(--s-4)}
  .card-head h2{font:500 var(--t-card)/1.3 var(--font-text);letter-spacing:-.01em}
  .card-head .meta{margin-top:var(--s-1);color:var(--muted);font-size:var(--t-label);font-variant-numeric:tabular-nums}
  .hint{margin-top:var(--s-3);font-size:var(--t-body);line-height:1.6}
  .hint a{color:var(--action)}
  .note{margin:var(--s-3) 0 0;color:var(--muted);font-size:var(--t-label)}
  .err{margin:var(--s-3) 0 0;color:var(--state-bad);font-size:var(--t-small);white-space:pre-wrap}
  .empty{padding:var(--s-5) 0;font-size:var(--t-body)}
  code{font-family:var(--font-mono);font-size:var(--t-small);background:rgba(16,20,24,.06);
    padding:2px 6px;border-radius:var(--r-sm)}

  /* ---------- 账号列表 ---------- */
  .list{overflow-x:auto}
  .list table{width:100%;border-collapse:collapse;font-size:var(--t-body)}
  .list th{text-align:left;padding:0 var(--s-3) var(--s-2);border-bottom:1px solid var(--line);
    color:var(--muted);font:500 var(--t-label)/1.2 var(--font-text);white-space:nowrap}
  .list td{padding:var(--s-3);border-bottom:1px solid var(--line);vertical-align:middle}
  .list tbody tr:last-child td{border-bottom:0}
  .list tbody tr{transition:background-color var(--m-out) var(--ease)}
  .list tbody tr:hover{background:rgba(16,20,24,.04)}
  .list td:first-child{font-weight:500}
  .list td.labcell{white-space:nowrap}
  .list .lab-wrap{display:inline-flex;align-items:center;gap:var(--s-2);min-width:0;max-width:100%}
  .list .lab{cursor:pointer;max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
    border-bottom:1px solid var(--line-strong);
    background:linear-gradient(var(--ink),var(--ink)) no-repeat 0 100%/0 1px;
    transition:background-size var(--m-in) var(--ease)}
  .list .lab:hover{background-size:100% 1px}
  .list .pen{width:var(--btn-h-sm);padding:0}
  .list .pen svg{fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
  .list .lab-edit{height:var(--btn-h-sm);width:auto;min-width:140px;max-width:220px;padding:0 var(--s-2);
    font-weight:500;font-size:var(--t-body);border-color:var(--action);box-shadow:0 0 0 3px rgba(140,170,70,.30)}
  .list .num{font-variant-numeric:tabular-nums;white-space:nowrap}
  .list .time{color:var(--muted);font-size:var(--t-small);font-variant-numeric:tabular-nums;white-space:nowrap}
  .list td.ops{white-space:nowrap}
  .list [data-del]:hover{color:var(--state-bad);border-color:var(--state-bad)}
  .list .rgn{display:inline-block;padding:1px 6px;border:1px solid var(--line-strong);border-radius:var(--r-sm);
    color:var(--muted);font-size:var(--t-label);font-weight:500;white-space:nowrap}
  .list .msg{margin-top:var(--s-1);color:var(--muted);font-size:var(--t-small)}

  .toksum{margin-top:var(--s-4);display:flex;flex-wrap:wrap;align-items:center;gap:var(--s-2) var(--s-4);
    padding:var(--s-2) var(--s-4);border:1px solid var(--line);border-radius:var(--r-md);
    background:var(--surface);font-size:var(--t-small);color:var(--muted)}
  .toksum b{color:var(--ink);font-weight:500}
  .toksum .toksum-item{display:inline-flex;align-items:center;gap:var(--s-2);white-space:nowrap}
  .toksum .toksum-num{font-weight:500;color:var(--ink);font-variant-numeric:tabular-nums}
  .toksum .toksum-num.is-warn{color:var(--state-warn)}
  .toksum .toksum-num.is-bad{color:var(--state-bad)}
  .alertbar{margin-top:var(--s-4);padding:var(--s-3) var(--s-4);border:1px solid rgba(201,138,0,.35);
    border-radius:var(--r-md);background:rgba(201,138,0,.08);font-size:var(--t-small);line-height:1.7}
  .alertbar--bad{border-color:rgba(214,69,69,.35);background:rgba(214,69,69,.07)}
  .alertbar b{font-weight:500}
  .alertbar ul{margin:var(--s-2) 0 0;padding-left:var(--s-5)}
  .alertbar li{margin:var(--s-1) 0}
  .tag+.tag{margin-left:var(--s-1)}
  .tag{display:inline-flex;align-items:center;gap:var(--s-2);padding:3px 8px;border-radius:var(--r-sm);
    background:rgba(16,20,24,.06);color:var(--ink);font:500 var(--t-label)/1.4 var(--font-text);white-space:nowrap}
  .tag::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--muted);flex:none}
  .t-ok::before{background:var(--state-ok)}
  .t-warn::before{background:var(--state-warn)}
  .t-bad::before{background:var(--state-bad)}

  /* ---------- 设备码 ---------- */
  .pass-box{margin-top:var(--s-3);padding:var(--s-3);border:1px solid var(--line);border-radius:var(--r-md);
    background:var(--bg)}
  .pass-box .code{font-family:var(--font-mono);font-size:var(--t-card);letter-spacing:.04em}

  /* ---------- 通知设置弹窗 ---------- */
  .nv-mask{position:fixed;inset:0;z-index:60;background:rgba(16,20,24,.40);display:flex;align-items:center;
    justify-content:center;padding:var(--s-5)}
  .nv-card{width:min(560px,100%);max-height:min(88vh,820px);display:flex;flex-direction:column;
    background:var(--surface);border:1px solid var(--line-strong);border-radius:var(--r-lg);overflow:hidden}
  .nv-head{display:flex;align-items:center;justify-content:space-between;gap:var(--s-3);
    padding:var(--s-4) var(--s-5);border-bottom:1px solid var(--line)}
  .nv-head h3{font:500 var(--t-card)/1.3 var(--font-text)}
  .nv-x{width:var(--btn-h-sm);padding:0;font-size:var(--t-card);line-height:1}
  .nv-body{padding:var(--s-2) var(--s-5) var(--s-4);overflow:auto}
  .nv-h{display:flex;align-items:center;gap:var(--s-2);margin:var(--s-3) 0;
    font:500 var(--t-body)/1.3 var(--font-text);cursor:pointer}
  .nv-h input{appearance:none;-webkit-appearance:none;flex:none;width:18px;height:18px;margin:0;padding:0;
    border:1px solid var(--line-strong);border-radius:var(--r-sm);background:var(--bg);cursor:pointer;
    transition:background-color var(--m-out) var(--ease),border-color var(--m-out) var(--ease)}
  .nv-h input:hover{border-color:rgba(16,20,24,.45)}
  .nv-h input:checked{border-color:var(--action);background:var(--action)
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3.6 8.4l3 3 5.8-6.4' fill='none' stroke='%230f0f0f' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")
    center/14px no-repeat}
  .nv-field{display:grid;gap:var(--s-2);margin-bottom:var(--s-3)}
  .nv-field label{font-size:var(--t-small);font-weight:500}
  .nv-grid{display:grid;grid-template-columns:1fr 1fr;gap:0 var(--s-4)}
  .nv-grid .nv-field{min-width:0;margin-bottom:var(--s-3)}
  .nv-tip{margin:var(--s-2) 0 0;color:var(--muted);font-size:var(--t-small);line-height:1.7}
  .nv-tip a{color:var(--action)}
  .nv-warn{color:var(--state-warn)}
  .nv-cmd{display:flex;align-items:center;gap:var(--s-2);margin-top:var(--s-2);padding:var(--s-2) var(--s-3);
    border:1px solid var(--line);border-radius:var(--r-sm);background:var(--bg)}
  .nv-cmd code{flex:1;min-width:0;background:none;padding:0;overflow-x:auto;white-space:nowrap}
  .nv-os{display:inline-flex;gap:var(--s-1);margin-top:var(--s-3)}
  .nv-os .btn--sm{border-color:var(--line)}
  .nv-os .on{background:var(--ink);border-color:var(--ink);color:var(--bg)}
  .nv-foot{display:flex;align-items:center;gap:var(--s-3);padding:var(--s-4) var(--s-5);
    border-top:1px solid var(--line)}
  .nv-msg{flex:1;min-height:20px;color:var(--muted);font-size:var(--t-small)}

  .foot{margin-top:var(--s-7);color:var(--muted);font-size:var(--t-label)}

  @media (max-width:1279px){
    .cols{grid-template-columns:minmax(0,1fr)}
  }
  @media (max-width:899px){
    .list table,.list tbody,.list tr,.list td{display:block}
    .list thead{display:none}
    .list tbody{display:grid;gap:var(--s-3)}
    .list tr{padding:var(--s-3);border:1px solid var(--line);border-radius:var(--r-md)}
    .list td{display:flex;align-items:center;justify-content:space-between;gap:var(--s-3);
      padding:var(--s-2) 0;border:0;text-align:right}
    .list td::before{content:attr(data-label);flex:none;text-align:left;color:var(--muted);
      font:500 var(--t-label)/1.2 var(--font-text)}
    .list td:first-child{padding-bottom:var(--s-3);margin-bottom:var(--s-2);border-bottom:1px solid var(--line)}
    .list td:first-child::before{display:none}
    .list td.st{flex-wrap:wrap;justify-content:flex-end}
    .list td.st>.msg{flex:1 1 100%;text-align:right}
    .list td:last-child{padding-top:var(--s-3)}
  }
  @media (max-width:639px){
    .bar-actions{display:grid;grid-template-columns:1fr 1fr;gap:var(--s-2);width:100%}
    .bar-actions .stat{grid-column:1/-1;margin:0}
    .bar-actions .btn{width:100%}
    .btn--sm{height:var(--btn-h)}
    .nv-grid{grid-template-columns:1fr}
  }
  @media (prefers-reduced-motion:reduce){
    *{transition:none!important;animation:none!important}
  }
</style>
</head>
<body>
<a class="skip-link" href="#top">跳到主要内容</a>
<main id="top">
<div class="wrap">

  <div id="loginView">
    <div class="bar">
      <div class="brand">
        <span class="mark" aria-hidden="true">签</span>
        <div>
          <h1>签到控制台</h1>
          <p class="sub">Trae、WorkBuddy、Qoder、MiniMax Code 每日签到</p>
        </div>
      </div>
    </div>
    <div class="cols" style="grid-template-columns:minmax(0,460px);margin-top:var(--s-6)">
      <div class="card">
        <div class="card-head"><h2>登录控制台</h2></div>
        <div class="field">
          <label for="pwd">登录密码</label>
          <input id="pwd" type="password" placeholder="ADMIN_TOKEN" autocomplete="current-password">
        </div>
        <div class="row" style="margin-top:var(--s-4)">
          <button type="button" class="btn btn--primary" id="loginbtn">登录控制台</button>
        </div>
        <p class="hint">密码就是这台机器上配置的 <code>ADMIN_TOKEN</code>。登录状态存在本机浏览器，关掉页面重新打开也不用再输。</p>
        <div class="err" id="loginErr"></div>
      </div>
    </div>
  </div>

  <div id="mainView" hidden>
    <header class="bar">
      <div class="brand">
        <span class="mark" aria-hidden="true">签</span>
        <div>
          <h1>签到控制台</h1>
          <p class="sub">Trae、WorkBuddy、Qoder、MiniMax Code 每日签到</p>
        </div>
      </div>
      <div class="bar-actions">
        <p class="stat">今日已签 <b id="statAll">—</b></p>
        <a class="btn btn--secondary" href="https://github.com/KaraBilly/auto-checkin" target="_blank" rel="noopener noreferrer">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 .5C5.73.5.9 5.34.9 11.6c0 4.91 3.17 9.07 7.57 10.53.55.1.75-.24.75-.53 0-.26-.01-1.13-.02-2.05-3.08.67-3.73-1.31-3.73-1.31-.5-1.28-1.23-1.62-1.23-1.62-1-.69.08-.67.08-.67 1.11.08 1.7 1.14 1.7 1.14.98 1.69 2.58 1.2 3.21.92.1-.72.39-1.21.7-1.48-2.46-.28-5.05-1.23-5.05-5.48 0-1.21.43-2.2 1.14-2.98-.12-.28-.5-1.41.11-2.94 0 0 .93-.3 3.05 1.14a10.5 10.5 0 0 1 5.56 0c2.11-1.44 3.04-1.14 3.04-1.14.61 1.53.23 2.66.11 2.94.71.78 1.14 1.77 1.14 2.98 0 4.26-2.6 5.19-5.07 5.47.4.34.75 1.01.75 2.04 0 1.48-.01 2.68-.01 3.04 0 .29.19.64.76.53 4.4-1.46 7.56-5.62 7.56-10.53C23.1 5.34 18.27.5 12 .5z"/></svg>
          <span>GitHub 仓库</span>
        </a>
        <button type="button" class="btn btn--secondary" id="scheduleOpen">自动签到</button>
        <button type="button" class="btn btn--secondary" id="notifyOpen">通知设置</button>
        <button type="button" class="btn btn--primary" id="runAll">签到全部账号</button>
      </div>
    </header>

    <nav class="tabs" role="tablist" aria-label="平台">
      <button type="button" class="tab" role="tab" id="tab-trae" aria-controls="panel-trae" aria-selected="true" data-tab="trae">Trae <b id="cntTrae">0</b></button>
      <button type="button" class="tab" role="tab" id="tab-wb" aria-controls="panel-wb" aria-selected="false" data-tab="wb">WorkBuddy <b id="cntWb">0</b></button>
      <button type="button" class="tab" role="tab" id="tab-qoder" aria-controls="panel-qoder" aria-selected="false" data-tab="qoder">Qoder <b id="cntQoder">0</b></button>
      <button type="button" class="tab" role="tab" id="tab-minimax" aria-controls="panel-minimax" aria-selected="false" data-tab="minimax">MiniMax Code <b id="cntMinimax">0</b></button>
    </nav>

    <div class="toksum" id="creditSummary" hidden></div>
    <div class="toksum" id="tokenSummary" hidden></div>
    <div class="alertbar" id="tokenAlerts" role="status" hidden></div>

    <section class="panel" id="panel-trae" role="tabpanel" aria-labelledby="tab-trae">
      <div class="cols">
        <div class="card">
          <div class="card-head">
            <div>
              <h2>Trae 账号</h2>
              <p class="meta">上次运行 <span id="lastRun-trae">—</span></p>
            </div>
            <div class="row">
              <button type="button" class="btn btn--primary" data-run="trae">立即签到</button>
              <button type="button" class="btn btn--secondary" data-refresh="trae">刷新列表</button>
            </div>
          </div>
          <div class="err" id="err-trae"></div>
          <div class="list" id="list-trae"><p class="empty">正在读取账号…</p></div>
        </div>
        <div class="card">
          <div class="card-head"><h2>添加 Trae 账号</h2></div>
          <div class="row">
            <button type="button" class="btn btn--secondary" id="traeQr">打开扫码登录页</button>
          </div>
          <p class="hint" id="traeQrStatus">点按钮打开官方登录页，用抖音扫码。登录完成后浏览器会停在一个打不开的本地页面，把地址栏里的整段链接复制到下面。</p>
          <div id="traeQrFallback" style="margin-top:var(--s-4)">
            <div class="field">
              <label for="traeQrUrl">登录后地址栏的链接</label>
              <input id="traeQrUrl" placeholder="http://127.0.0.1:17388/…">
            </div>
            <div class="row" style="margin-top:var(--s-3)">
              <button type="button" class="btn btn--secondary" id="traeQrClaim">绑定账号</button>
            </div>
            <div class="err" id="traeQrErr"></div>
          </div>
          <p class="hint">扫码走官网抖音授权，设备密钥由本服务现场生成并加密保存。</p>
        </div>
      </div>
    </section>

    <section class="panel" id="panel-wb" role="tabpanel" aria-labelledby="tab-wb" hidden>
      <div class="cols">
        <div class="card">
          <div class="card-head">
            <div>
              <h2>WorkBuddy 账号</h2>
              <p class="meta">上次运行 <span id="lastRun-wb">—</span></p>
            </div>
            <div class="row">
              <button type="button" class="btn btn--primary" data-run="wb">立即签到</button>
              <button type="button" class="btn btn--secondary" data-refresh="wb">刷新列表</button>
            </div>
          </div>
          <div class="err" id="err-wb"></div>
          <div class="list" id="list-wb"><p class="empty">正在读取账号…</p></div>
        </div>
        <div class="card">
          <div class="card-head"><h2>添加 WorkBuddy 账号</h2></div>
          <div class="row">
            <button type="button" class="btn btn--secondary" id="wbQr">打开扫码登录页</button>
          </div>
          <p class="hint" id="wbQrStatus">点按钮在新窗口打开官方登录页，用微信扫码并确认，账号会自动保存。</p>
          <p class="hint">二维码由官方登录页渲染，本服务不接触你的微信信息。</p>
        </div>
      </div>
    </section>

    <section class="panel" id="panel-qoder" role="tabpanel" aria-labelledby="tab-qoder" hidden>
      <div class="cols">
        <div class="card">
          <div class="card-head">
            <div>
              <h2>Qoder 账号</h2>
              <p class="meta">上次运行 <span id="lastRun-qoder">—</span></p>
            </div>
            <div class="row">
              <button type="button" class="btn btn--primary" data-run="qoder">立即签到</button>
              <button type="button" class="btn btn--secondary" data-refresh="qoder">刷新列表</button>
            </div>
          </div>
          <div class="err" id="err-qoder"></div>
          <div class="list" id="list-qoder"><p class="empty">正在读取账号…</p></div>
        </div>
        <div class="card">
          <div class="card-head"><h2>添加 Qoder 账号</h2></div>
          <div class="row">
            <button type="button" class="btn btn--secondary" id="qoderAddCn">添加国内版账号</button>
            <button type="button" class="btn btn--secondary" id="qoderAddIntl">添加国际版账号</button>
          </div>
          <p class="hint" id="qoderQrStatus">点按钮在新窗口打开官方授权页，用要签到的账号确认一次，账号会自动保存。</p>
          <p class="hint">国内版走 qoder.com.cn，国际版走 qoder.com，两边账号体系独立，需要分别添加。</p>
        </div>
      </div>
    </section>

    <section class="panel" id="panel-minimax" role="tabpanel" aria-labelledby="tab-minimax" hidden>
      <div class="cols cols--wide">
        <div class="card">
          <div class="card-head">
            <div>
              <h2>MiniMax Code 账号</h2>
              <p class="meta">上次运行 <span id="lastRun-minimax">—</span></p>
            </div>
            <div class="row">
              <button type="button" class="btn btn--primary" data-run="minimax">立即签到</button>
              <button type="button" class="btn btn--secondary" data-refresh="minimax">刷新列表</button>
            </div>
          </div>
          <div class="err" id="err-minimax"></div>
          <div class="list" id="list-minimax"><p class="empty">正在读取账号…</p></div>
        </div>
        <div class="card">
          <div class="card-head"><h2>添加 MiniMax Code 账号</h2></div>
          <div class="row">
            <button type="button" class="btn btn--secondary" id="minimaxAddCn">添加国内版账号</button>
            <button type="button" class="btn btn--secondary" id="minimaxAddIo">添加国际版账号</button>
          </div>
          <p class="hint" id="minimaxQrStatus">点按钮申请设备码，在新窗口打开官方授权页登录并确认，本页会自动保存账号。</p>
          <div class="pass-box" id="minimaxCodeBox" hidden>
            <div>授权码 <span class="code" id="minimaxUserCode">—</span></div>
            <p class="note">授权页已自动带上这个码；如果页面没带上，手动填进去即可。</p>
          </div>
          <p class="hint">走官方 OAuth 设备码流程，拿到的是一条独立的 refresh token 链，不会影响本机 MiniMax Code 客户端的登录态。</p>
        </div>
      </div>
    </section>
  </div>

  <p class="foot">构建 ${BUILD}</p>
</div>
</main>
<script>
var $ = function(s){ return document.querySelector(s); };
var PWD_KEY = 'signin-admin-pwd';
var state = { tok:'', tab:'trae', data:{ trae:null, wb:null, qoder:null, minimax:null } };

function esc(s){ return String(s==null?'':s).replace(/[&<>"]/g, function(c){
  return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];
}); }
function fmt(n){ return n==null||n==='' ? '—' : String(n); }

/* ---------------- 令牌过期提醒（网页横幅 + 账号行小标） ---------------- */
function tokenTagHtml(a){
  // 已被服务端判成 token_dead 的账号，状态列本来就有「令牌失效」标签，不重复显示
  if(a.lastState === 'token_dead') return '';
  if(a.tokenState === 'expired') return '<span class="tag t-bad">令牌已过期</span>';
  if(a.tokenState === 'expiring'){
    var left = Number(a.tokenRemainingMs != null ? a.tokenRemainingMs : ((a.tokenExpiresAt || 0) - Date.now()));
    var text = left <= 0 ? '令牌已过期' : (left < 3600000 ? '令牌即将过期' : (left < 86400000 ? '令牌 ' + Math.ceil(left/3600000) + ' 小时后过期' : '令牌 ' + Math.ceil(left/86400000) + ' 天后过期'));
    return '<span class="tag ' + (a.tokenLevel === 'urgent' ? 't-bad' : 't-warn') + '">' + text + '</span>';
  }
  return '';
}
function tokenDetail(a){
  var exp = Number(a.tokenExpiresAt || 0);
  if(!exp) return (a.lastMsg || '令牌已失效，请重新添加账号');
  var t = new Date(exp + 8*3600e3).toISOString().slice(5, 16).replace('T', ' ');
  var left = exp - Date.now();
  if(a.tokenState === 'expired' || left <= 0) return '已于 ' + t + ' 过期';
  if(left < 3600000) return '不足 1 小时后过期（' + t + '）';
  if(left < 86400000) return '约 ' + Math.ceil(left/3600000) + ' 小时后过期（' + t + '）';
  return '约 ' + Math.ceil(left/86400000) + ' 天后过期（' + t + '）';
}
function renderCreditSummary(d){
  var box = $('#creditSummary');
  if(!box) return;
  var days = (d && d.days) || (d && d.warningDays) || 7;
  var rows = (d && d.summary) || [];
  if(!rows.length){ box.hidden = true; box.innerHTML = ''; return; }
  var totals = (d && d.totals) || {};
  function fmtNum(n){
    var v = Number(n || 0);
    if(!v) return '0';
    return String(Math.round(v * 100) / 100);
  }
  function fmtExp(ms){ return new Date(Number(ms) + 8*3600e3).toISOString().slice(5,16).replace('T',' '); }
  box.innerHTML = '<b>' + esc(days) + ' 天内积分到期</b>'
    + rows.map(function(p){
        var exp = Number(p.expiringCredits || 0);
        var dead = Number(p.expiredCredits || 0);
        var total = Number(p.totalRemaining || 0);
        var hasExp = !!p.hasExpiry;
        var errs = Number(p.errors || 0);
        var cls = dead ? ' is-bad' : (exp ? ' is-warn' : '');
        var text;
        if(exp) text = fmtNum(exp) + ' 积分即将过期';
        else if(!p.accounts) text = '无账号';
        else if(!hasExp && total > 0) text = '无到期信息（余额 ' + fmtNum(total) + '）';
        else text = '无即将过期';
        if(dead) text += '（已过期 ' + fmtNum(dead) + '）';
        if(errs) text += '（' + errs + ' 个账号读取失败）';
        var near = p.nextExpiresAt ? ' · 最近到期：' + fmtExp(p.nextExpiresAt) : '';
        return '<span class="toksum-item">' + esc(p.name || p.platform) + ' <span class="toksum-num' + cls + '">' + esc(text) + '</span>' + esc(near) + '</span>';
      }).join('')
    + (Number(totals.expiringCredits || 0) > 0
        ? '<span class="toksum-item">合计 <span class="toksum-num is-warn">' + fmtNum(totals.expiringCredits) + ' 积分</span></span>'
        : '');
  box.hidden = false;
}
function renderTokenSummary(d){
  var box = $('#tokenSummary');
  if(!box) return;
  var days = (d && d.days) || (d && d.warningDays) || 7;
  var rows = (d && d.summary) || [];
  if(!rows.length){ box.hidden = true; box.innerHTML = ''; return; }
  var totals = (d && d.totals) || {};
  box.innerHTML = '<b>' + esc(days) + ' 天内令牌到期</b>'
    + rows.map(function(p){
        var exp = Number(p.expiringWithinDays || 0);
        var dead = Number(p.expired || 0);
        var unknown = Number(p.unknown || 0);
        var acc = Number(p.accessExpiringWithinDays || 0);
        var cls = dead ? ' is-bad' : (exp ? ' is-warn' : '');
        var text = dead ? (exp ? exp + ' 个即将过期，' + dead + ' 个已过期' : dead + ' 个已过期') : (exp ? exp + ' 个即将过期' : '无即将过期');
        if(acc) text += '（另有 ' + acc + ' 个 access token 即将过期，会自动续期）';
        if(unknown) text += '（' + unknown + ' 个未识别到期时间）';
        var near = [];
        function fmtExp(ms){ return new Date(Number(ms) + 8*3600e3).toISOString().slice(5,16).replace('T',' '); }
        if(p.nextAccessExpiresAt) near.push('最近 access：' + fmtExp(p.nextAccessExpiresAt));
        if(p.nextRefreshExpiresAt) near.push('最近 refresh：' + fmtExp(p.nextRefreshExpiresAt));
        var nearText = near.length ? ' · ' + near.join(' / ') : '';
        return '<span class="toksum-item">' + esc(p.name || p.platform) + ' <span class="toksum-num' + cls + '">' + esc(text) + '</span>' + esc(nearText) + '</span>';
      }).join('')
    + (Number(totals.expiringWithinDays || 0) + Number(totals.expired || 0) > 0
        ? '<span class="toksum-item">合计 <span class="toksum-num is-warn">' + (Number(totals.expiringWithinDays || 0) + Number(totals.expired || 0)) + '</span></span>'
        : '');
  box.hidden = false;
}
function renderTokenAlerts(d){
  var box = $('#tokenAlerts');
  if(!box) return;
  renderTokenSummary(d);
  var list = (d && d.alerts) || [];
  if(!list.length){ box.hidden = true; box.innerHTML = ''; return; }
  var names = API_URL.name || {};
  var anyDead = list.some(function(a){ return a.tokenState === 'expired' || a.lastState === 'token_dead'; });
  box.className = 'alertbar' + (anyDead ? ' alertbar--bad' : '');
  box.innerHTML = '<b>' + (anyDead ? '有账号的登录令牌已失效或即将过期' : '有账号的登录令牌即将过期')
    + '</b>：请到对应标签页重新添加账号，结果也会通过通知渠道提醒。'
    + '<ul>' + list.map(function(a){
        return '<li>' + esc(names[a.platform] || a.platform) + ' · ' + esc(a.label || a.id) + '：' + esc(tokenDetail(a)) + '</li>';
      }).join('') + '</ul>';
  box.hidden = false;
}

/* 状态由服务端按当天判定（signedToday / ranToday），前端不自行推测 */
function bjToday(){
  return new Date(Date.now() + 8*3600e3).toISOString().slice(0,10);
}

function tagTrae(a, now){
  if(a.signedToday) return '<span class="tag t-ok">已签</span>';
  if(a.cooldownUntil && a.cooldownUntil > now){
    return '<span class="tag t-warn">限流 ' + Math.ceil((a.cooldownUntil-now)/60000) + ' 分钟</span>';
  }
  if(a.lastState==='token_dead') return '<span class="tag t-bad">令牌失效</span>';
  if(a.lastState==='pending' && a.ranToday) return '<span class="tag t-warn">待确认</span>';
  if(a.lastState==='error' && a.ranToday) return '<span class="tag t-bad">签到失败</span>';
  if(!a.hasKeys) return '<span class="tag t-warn">缺设备密钥</span>';
  return '<span class="tag t-idle">今日未签</span>';
}
function msgTrae(a){
  if(a.signedToday) return a.lastState==='checked' ? (a.lastMsg||'') : '';
  if(a.lastState==='token_dead') return a.lastMsg || '';
  if(a.lastState==='pending' && a.ranToday) return a.lastMsg || '';
  if(a.lastState==='error' && a.ranToday) return a.lastMsg || '';
  return '';
}

function tagWb(a){
  if(a.signedToday) return '<span class="tag t-ok">已签</span>';
  if(a.lastState==='token_dead') return '<span class="tag t-bad">令牌失效</span>';
  if(a.lastState==='error' && a.ranToday) return '<span class="tag t-bad">签到失败</span>';
  return '<span class="tag t-idle">今日未签</span>';
}
function msgWb(a){
  if(a.signedToday) return a.lastState==='checked' ? (a.lastMsg||'') : '';
  if(a.lastState==='token_dead') return a.lastMsg || '';
  if(a.lastState==='error' && a.ranToday) return a.lastMsg || '';
  return '';
}

function tagQoder(a, now){
  if(a.signedToday) return '<span class="tag t-ok">已签</span>';
  if(a.cooldownUntil && a.cooldownUntil > now){
    return '<span class="tag t-warn">限流 ' + Math.ceil((a.cooldownUntil-now)/60000) + ' 分钟</span>';
  }
  if(a.lastState==='token_dead') return '<span class="tag t-bad">令牌失效</span>';
  if(a.lastState==='pending' && a.ranToday) return '<span class="tag t-warn">待确认</span>';
  if(a.lastState==='error' && a.ranToday) return '<span class="tag t-bad">签到失败</span>';
  if(a.lastState==='wait' && a.ranToday){
    return '<span class="tag t-idle">无可领</span>';
  }
  return '<span class="tag t-idle">今日未签</span>';
}
function msgQoder(a){
  if(a.signedToday) return a.lastMsg || '';
  if(a.lastState==='token_dead' || a.lastState==='error' || a.lastState==='pending' || a.lastState==='wait'){
    return a.lastMsg || '';
  }
  return '';
}

function tagMinimax(a, now){
  if(a.signedToday) return '<span class="tag t-ok">已签</span>';
  if(a.cooldownUntil && a.cooldownUntil > now){
    return '<span class="tag t-warn">冷却 ' + Math.ceil((a.cooldownUntil-now)/60000) + ' 分钟</span>';
  }
  if(a.lastState==='token_dead') return '<span class="tag t-bad">令牌失效</span>';
  if(a.lastState==='error' && a.ranToday) return '<span class="tag t-bad">签到失败</span>';
  if(a.lastState==='wait' && a.ranToday) return '<span class="tag t-idle">无可领</span>';
  return '<span class="tag t-idle">今日未签</span>';
}
function msgMinimax(a){
  if(a.signedToday) return a.lastState==='checked' ? (a.lastMsg||'') : '';
  if(a.lastState==='token_dead' || a.lastState==='error' || a.lastState==='wait') return a.lastMsg || '';
  return '';
}

function api(path, opts){
  opts = opts || {};
  return fetch(path, {
    method: opts.method || 'GET',
    body: opts.body,
    headers: { 'Content-Type':'application/json', 'X-Admin-Token': state.tok }
  }).then(function(res){
    return res.json().catch(function(){ return { error:'响应无法解析' }; }).then(function(data){
      if(res.status === 401){
        var msg = data.error || '登录已失效，请重新登录';
        logout(msg);
        throw new Error(msg);
      }
      if(!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
      return data;
    });
  });
}

function setLoginErr(m){ $('#loginErr').textContent = m ? String(m) : ''; }
function showErr(p, e){ $('#err-' + p).textContent = e ? String(e.message || e) : ''; }

/* ---------------- 标签页：指示块只靠 transform 滑动 ---------------- */

var tabInd = null, tabAt = null, tabInstant = true;
function placeTabs(){
  var list = document.querySelector('.tabs');
  if(!list) return;
  if(!tabInd){
    tabInd = document.createElement('span');
    tabInd.className = 'tab-ind';
    tabInd.setAttribute('aria-hidden','true');
    list.insertBefore(tabInd, list.firstChild);
  }
  var sel = list.querySelector('.tab[aria-selected="true"]');
  if(!sel || !sel.offsetWidth){ tabInd.style.opacity = '0'; return; }
  tabInd.style.opacity = '';
  var to = { x: sel.offsetLeft, y: sel.offsetTop, w: sel.offsetWidth, h: sel.offsetHeight };
  function set(b, sx, sy){
    tabInd.style.setProperty('--x', b.x + 'px');
    tabInd.style.setProperty('--y', b.y + 'px');
    tabInd.style.setProperty('--w', b.w + 'px');
    tabInd.style.setProperty('--h', b.h + 'px');
    tabInd.style.setProperty('--sx', String(sx == null ? 1 : sx));
    tabInd.style.setProperty('--sy', String(sy == null ? 1 : sy));
  }
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(tabInstant || reduce || !tabAt || !to.w || !to.h){
    tabInd.classList.add('is-jump');
    set(to);
    void tabInd.offsetWidth;
    tabInd.classList.remove('is-jump');
  }else{
    /* 先按旧位置、旧尺寸画出来，再让它滑到新位置并长到新尺寸 */
    tabInd.classList.add('is-jump');
    set({ x: tabAt.x, y: tabAt.y, w: to.w, h: to.h }, tabAt.w / to.w, tabAt.h / to.h);
    void tabInd.offsetWidth;
    tabInd.classList.remove('is-jump');
    set(to);
  }
  tabAt = to;
  tabInstant = false;
}

function selectTab(t){
  var p = t.dataset.tab;
  state.tab = p;
  document.querySelectorAll('.tab').forEach(function(x){
    x.setAttribute('aria-selected', x === t ? 'true' : 'false');
  });
  ['trae','wb','qoder','minimax'].forEach(function(k){ $('#panel-' + k).hidden = p !== k; });
  placeTabs();
}

document.querySelectorAll('.tab').forEach(function(t){
  t.onclick = function(){ selectTab(t); };
  t.onkeydown = function(ev){
    if(ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
    ev.preventDefault();
    var tabs = Array.prototype.slice.call(document.querySelectorAll('.tab'));
    var i = tabs.indexOf(t);
    var next = tabs[(i + (ev.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    next.focus();
    selectTab(next);
  };
});
window.addEventListener('resize', function(){ tabInstant = true; placeTabs(); });

/* ---------------- 登录 / 登出 ---------------- */

function login(password){
  var v = String(password==null?'':password).trim();
  if(!v){ setLoginErr('请输入登录密码'); return; }
  var btn = $('#loginbtn');
  btn.disabled = true; btn.textContent = '登录中…';
  return fetch('/api/ping', { headers: { 'X-Admin-Token': v } })
    .then(function(res){
      return res.json().catch(function(){ return { error:'响应无法解析' }; }).then(function(d){
        if(!res.ok) throw new Error(d.error || ('HTTP ' + res.status));
        state.tok = v;
        localStorage.setItem(PWD_KEY, v);
        setLoginErr('');
        $('#loginView').hidden = true;
        $('#mainView').hidden = false;
        tabInstant = true;
        placeTabs();
        loadAll();
      });
    })
    .catch(function(e){ setLoginErr(e.message || e); })
    .then(function(){ btn.disabled = false; btn.textContent = '登录控制台'; });
}

function logout(msg){
  stopWbQr(); stopQoderQr(); stopMinimaxQr();
  state.tok = '';
  state.data = { trae:null, wb:null, qoder:null, minimax:null };
  localStorage.removeItem(PWD_KEY);
  $('#pwd').value = '';
  $('#list-trae').innerHTML = '<p class="empty">正在读取账号…</p>';
  $('#list-wb').innerHTML = '<p class="empty">正在读取账号…</p>';
  $('#list-qoder').innerHTML = '<p class="empty">正在读取账号…</p>';
  $('#list-minimax').innerHTML = '<p class="empty">正在读取账号…</p>';
  $('#statAll').textContent = '—';
  var ab = $('#tokenAlerts'); if(ab){ ab.hidden = true; ab.innerHTML = ''; }
  var ts = $('#tokenSummary'); if(ts){ ts.hidden = true; ts.innerHTML = ''; }
  var cs = $('#creditSummary'); if(cs){ cs.hidden = true; cs.innerHTML = ''; }
  showErr('trae',''); showErr('wb',''); showErr('qoder',''); showErr('minimax','');
  setLoginErr(msg || '');
  $('#mainView').hidden = true;
  $('#loginView').hidden = false;
}

/* ---------------- 列表渲染 ---------------- */

function lastRunOf(list){
  var times = list.map(function(a){ return a.lastRun; }).filter(Boolean).sort();
  return times.length ? times[times.length-1].replace('T',' ').slice(0,16) : (list.length ? '暂无记录' : '暂无账号');
}

function renderTrae(d){
  var box = $('#list-trae'), now = Date.now();
  state.data.trae = d;
  $('#lastRun-trae').textContent = lastRunOf(d.accounts);
  $('#cntTrae').textContent = d.accounts.filter(function(a){ return a.signedToday; }).length + '/' + d.accounts.length;
  if(!d.accounts.length){ box.innerHTML = '<p class="empty">还没有账号，用右边的扫码登录添加一个。</p>'; return; }
  box.innerHTML = '<table><thead><tr><th>备注</th><th>状态</th><th>本次</th><th>余额</th><th>上次运行</th><th>操作</th></tr></thead><tbody>'
    + d.accounts.map(function(a){
        var m = msgTrae(a);
        var gain = (a.lastState==='checked' && a.lastCredit!=null) ? '+' + a.lastCredit : '—';
        return '<tr>'
          + '<td class="labcell" data-label="备注">' + labCellHtml('trae', a.id, a.label) + '</td>'
          + '<td class="st" data-label="状态">' + tagTrae(a, now) + tokenTagHtml(a)
            + (m ? '<div class="msg">' + esc(m) + '</div>' : '') + '</td>'
          + '<td class="num" data-label="本次">' + gain + '</td>'
          + '<td class="num" data-label="余额">' + fmt(a.credits) + '</td>'
          + '<td class="time" data-label="上次运行">' + (a.lastRun ? esc(a.lastRun.replace('T',' ').slice(5,16)) : '—') + '</td>'
          + '<td class="ops" data-label="操作"><button type="button" class="btn btn--secondary btn--sm" data-del="trae|' + esc(a.id) + '">删除</button></td>'
          + '</tr>';
      }).join('') + '</tbody></table>'
    + '<p class="note">点账号名或右边的铅笔可以改备注。</p>';
  bindDel();
}

function renderWb(d){
  var box = $('#list-wb');
  var today = bjToday();
  // WorkBuddy 的列表接口只返回 lastOkDate / lastRun，这里按当天现算今日状态
  d.accounts.forEach(function(a){
    a.signedToday = a.lastOkDate === today;
    a.ranToday = !!a.lastRun && a.lastRun.slice(0,10) === today;
  });
  state.data.wb = d;
  $('#lastRun-wb').textContent = lastRunOf(d.accounts);
  $('#cntWb').textContent = d.accounts.filter(function(a){ return a.signedToday; }).length + '/' + d.accounts.length;
  if(!d.accounts.length){ box.innerHTML = '<p class="empty">还没有账号，用右边的扫码登录添加一个。</p>'; return; }
  box.innerHTML = '<table><thead><tr><th>备注</th><th>状态</th><th>连签</th><th>本期</th><th>上次运行</th><th>操作</th></tr></thead><tbody>'
    + d.accounts.map(function(a){
        var m = msgWb(a);
        return '<tr>'
          + '<td class="labcell" data-label="备注">' + labCellHtml('wb', a.id, a.label) + '</td>'
          + '<td class="st" data-label="状态">' + tagWb(a) + tokenTagHtml(a)
            + (m ? '<div class="msg">' + esc(m) + '</div>' : '') + '</td>'
          + '<td class="num" data-label="连签">' + (a.streak==null ? '—' : a.streak + ' 天') + '</td>'
          + '<td class="num" data-label="本期">' + fmt(a.total) + '</td>'
          + '<td class="time" data-label="上次运行">' + (a.lastRun ? esc(a.lastRun.replace('T',' ').slice(5,16)) : '—') + '</td>'
          + '<td class="ops" data-label="操作"><button type="button" class="btn btn--secondary btn--sm" data-del="wb|' + esc(a.id) + '">删除</button></td>'
          + '</tr>';
      }).join('') + '</tbody></table>'
    + '<p class="note">点账号名或右边的铅笔可以改备注。</p>';
  bindDel();
}

function renderQoder(d){
  var box = $('#list-qoder'), now = Date.now();
  state.data.qoder = d;
  $('#lastRun-qoder').textContent = lastRunOf(d.accounts);
  $('#cntQoder').textContent = d.accounts.filter(function(a){ return a.signedToday; }).length + '/' + d.accounts.length;
  if(!d.accounts.length){ box.innerHTML = '<p class="empty">还没有账号，用右边的国内版或国际版按钮添加一个。</p>'; return; }
  box.innerHTML = '<table><thead><tr><th>备注</th><th>状态</th><th>本次</th><th>累计</th><th>上次运行</th><th>操作</th></tr></thead><tbody>'
    + d.accounts.map(function(a){
        var m = msgQoder(a);
        var gain = (a.lastState==='checked' && a.lastCredit!=null) ? '+' + a.lastCredit : '—';
        var intl = a.region === 'intl';
        var rgn = '<span class="rgn" title="' + (intl ? '国际版 qoder.com' : '国内版 qoder.com.cn') + '">'
          + (intl ? '国际版' : '国内版') + '</span>';
        return '<tr>'
          + '<td class="labcell" data-label="备注">' + labCellHtml('qoder', a.id, a.label, rgn) + '</td>'
          + '<td class="st" data-label="状态">' + tagQoder(a, now) + tokenTagHtml(a)
            + (m ? '<div class="msg">' + esc(m) + '</div>' : '') + '</td>'
          + '<td class="num" data-label="本次">' + gain + '</td>'
          + '<td class="num" data-label="累计">' + fmt(a.totalCredit) + '</td>'
          + '<td class="time" data-label="上次运行">' + (a.lastRun ? esc(a.lastRun.replace('T',' ').slice(5,16)) : '—') + '</td>'
          + '<td class="ops" data-label="操作"><button type="button" class="btn btn--secondary btn--sm" data-del="qoder|' + esc(a.id) + '">删除</button></td>'
          + '</tr>';
      }).join('') + '</tbody></table>'
    + '<p class="note">点账号名或右边的铅笔可以改备注。</p>';
  bindDel();
}

function renderMinimax(d){
  var box = $('#list-minimax'), now = Date.now();
  state.data.minimax = d;
  $('#lastRun-minimax').textContent = lastRunOf(d.accounts);
  $('#cntMinimax').textContent = d.accounts.filter(function(a){ return a.signedToday; }).length + '/' + d.accounts.length;
  if(!d.accounts.length){ box.innerHTML = '<p class="empty">还没有账号，用右边的设备码登录添加一个。</p>'; return; }
  box.innerHTML = '<table><thead><tr><th>备注</th><th>状态</th><th>连签</th><th>本次</th><th>累计</th><th>上次运行</th><th>操作</th></tr></thead><tbody>'
    + d.accounts.map(function(a){
        var m = msgMinimax(a);
        var gain = (a.lastState==='checked' && a.lastCredit!=null) ? '+' + a.lastCredit : '—';
        var rgn = '<span class="rgn">' + (a.region === 'io' ? '国际版' : '国内版') + '</span>';
        return '<tr>'
          + '<td class="labcell" data-label="备注">' + labCellHtml('minimax', a.id, a.label, rgn) + '</td>'
          + '<td class="st" data-label="状态">' + tagMinimax(a, now) + tokenTagHtml(a)
            + (m ? '<div class="msg">' + esc(m) + '</div>' : '') + '</td>'
          + '<td class="num" data-label="连签">' + (a.streak==null ? '—' : a.streak + ' 天') + '</td>'
          + '<td class="num" data-label="本次">' + gain + '</td>'
          + '<td class="num" data-label="累计">' + fmt(a.totalCredit) + '</td>'
          + '<td class="time" data-label="上次运行">' + (a.lastRun ? esc(a.lastRun.replace('T',' ').slice(5,16)) : '—') + '</td>'
          + '<td class="ops" data-label="操作"><button type="button" class="btn btn--secondary btn--sm" data-del="minimax|' + esc(a.id) + '">删除</button></td>'
          + '</tr>';
      }).join('') + '</tbody></table>'
    + '<p class="note">点账号名或右边的铅笔可以改备注。</p>';
  bindDel();
}

/* 备注单元格：名字 + 常驻铅笔，点哪个都能就地改名；extra 用来插版本小标 */
function labCellHtml(p, id, label, extra){
  var k = 'data-rename="' + p + '|' + esc(id) + '" data-name="' + esc(label) + '"';
  return '<span class="lab-wrap">'
    + '<span class="lab" ' + k + ' title="点击修改备注">' + esc(label) + '</span>'
    + (extra || '')
    + '<button class="pen btn btn--secondary btn--sm" type="button" ' + k + ' title="修改备注" aria-label="修改备注">'
    + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h3.6L19 8.6a2.2 2.2 0 0 0-3.1-3.1L4.5 16.9V20z"/></svg>'
    + '</button></span>';
}

/* 就地改名：把单元格换成输入框，回车/失焦保存，Esc 放弃 */
function startRename(el){
  var td = el.closest('td');
  if(!td || td.querySelector('.lab-edit')) return;
  var parts = el.dataset.rename.split('|');
  var p = parts[0], id = parts[1], old = el.dataset.name || '';
  var chip = td.querySelector('.rgn');            // 取消编辑时要把版本小标还原回去
  var extra = chip ? chip.outerHTML : '';
  td.innerHTML = '<input class="lab-edit" maxlength="40" aria-label="备注" ' +
                 'title="回车保存，Esc 取消" value="' + esc(old) + '">';
  var input = td.querySelector('.lab-edit');
  input.focus();
  input.select();

  var done = false;
  function restore(){ td.innerHTML = labCellHtml(p, id, old, extra); bindDel(); }
  function finish(save){
    if(done) return;
    done = true;
    var v = input.value.trim();
    if(!save || !v || v === old){ restore(); return; }
    input.disabled = true;
    var url = API_URL.rename[p];
    api(url, { method:'POST', body: JSON.stringify({ id:id, label:v }) })
      .then(function(){ return load(p); })
      .catch(function(e){ showErr(p, e); restore(); });
  }
  input.addEventListener('keydown', function(ev){
    if(ev.key === 'Enter'){ ev.preventDefault(); finish(true); }
    else if(ev.key === 'Escape'){ ev.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', function(){ finish(true); });
}

function bindDel(){
  document.querySelectorAll('[data-del]').forEach(function(b){
    b.onclick = function(){
      var parts = b.dataset.del.split('|');
      var p = parts[0], id = parts[1];
      if(!confirm('删除这个账号？')) return;
      var url = API_URL.remove[p];
      api(url, { method:'POST', body: JSON.stringify({ id:id }) })
        .then(function(){ return load(p); })
        .catch(function(e){ showErr(p, e); });
    };
  });

  document.querySelectorAll('[data-rename]').forEach(function(el){
    el.onclick = function(ev){ ev.stopPropagation(); startRename(el); };
  });
}

function renderStat(){
  var loaded = ['trae','wb','qoder','minimax'].filter(function(k){ return state.data[k]; });
  if(!loaded.length){ $('#statAll').textContent = '—'; return; }
  var all = [];
  loaded.forEach(function(k){ all = all.concat(state.data[k].accounts || []); });
  var signed = all.filter(function(a){ return a.signedToday; }).length;
  $('#statAll').textContent = signed + ' / ' + all.length;
  placeTabs();
}

/* ---------------- 加载与签到 ---------------- */

var API_URL = {
  list:  { trae:'/trae/api/list', wb:'/wb/api/list', qoder:'/qoder/api/list', minimax:'/minimax/api/list' },
  run:   { trae:'/trae/api/run?force=1', wb:'/wb/api/run?force=1', qoder:'/qoder/api/run?force=1', minimax:'/minimax/api/run?force=1' },
  rename:{ trae:'/trae/api/rename', wb:'/wb/api/rename', qoder:'/qoder/api/rename', minimax:'/minimax/api/rename' },
  remove:{ trae:'/trae/api/accounts/remove', wb:'/wb/api/remove', qoder:'/qoder/api/remove', minimax:'/minimax/api/remove' },
  name:  { trae:'Trae', wb:'WorkBuddy', qoder:'Qoder', minimax:'MiniMax Code' }
};

function load(p){
  return api(API_URL.list[p])
    .then(function(d){
      if(p === 'trae') renderTrae(d);
      else if(p === 'wb') renderWb(d);
      else if(p === 'qoder') renderQoder(d);
      else renderMinimax(d);
      renderStat();
    })
    .catch(function(e){ showErr(p, e); renderStat(); });
}

function loadAll(){
  return Promise.all([
    load('trae'), load('wb'), load('qoder'), load('minimax'),
    api('/api/token-alerts').then(renderTokenAlerts).catch(function(){}),
    api('/api/credit-expiry').then(renderCreditSummary).catch(function(){}),
  ]);
}

function runOne(p){
  var btns = document.querySelectorAll('[data-run="' + p + '"]');
  btns.forEach(function(b){ b.disabled = true; b.textContent = '签到中…'; });
  showErr(p, '');
  return api(API_URL.run[p], { method:'POST', body:'{}' })
    .then(function(d){
      var bad = (d.results || []).filter(function(r){ return r.state==='error' || r.state==='token_dead'; });
      if(bad.length) showErr(p, bad.map(function(r){ return r.label + ': ' + r.msg; }).join('\\n'));
      return load(p);
    })
    .catch(function(e){ showErr(p, e); })
    .then(function(){
      btns.forEach(function(b){ b.disabled = false; b.textContent = '立即签到'; });
    });
}

function runAll(){
  var btn = $('#runAll');
  btn.disabled = true; btn.textContent = '签到中…';
  showErr('trae',''); showErr('wb',''); showErr('qoder',''); showErr('minimax','');
  api('/api/run-all?force=1', { method:'POST', body:'{}' })
    .then(function(d){
      var lines = [];
      ['trae','wb','qoder','minimax'].forEach(function(k){
        var r = d[k] || {};
        if(r.error){ lines.push(API_URL.name[k] + ': ' + r.error); return; }
        (r.results || []).forEach(function(x){
          if(x.state==='error' || x.state==='token_dead') lines.push(x.label + ': ' + x.msg);
        });
      });
      if(lines.length){
        showErr('trae', lines.join('\\n'));
      }
      return loadAll();
    })
    .catch(function(e){ showErr('trae', e); })
    .then(function(){ btn.disabled = false; btn.textContent = '签到全部账号'; });
}

/* ---------------- Trae 扫码登录 ---------------- */

function startTraeQr(){
  var btn = $('#traeQr');
  var old = btn.textContent;
  btn.disabled = true; btn.textContent = '准备中…';
  $('#traeQrErr').textContent = '';
  return api('/trae/api/login/start', { method:'POST', body: '{}' })
    .then(function(d){
      var w = window.open(d.authUrl, 'trae-login', 'width=520,height=820');
      if(!w){
        $('#traeQrStatus').innerHTML = '新窗口被拦截了：<a href="' + esc(d.authUrl) + '" target="_blank" rel="noopener">点这里打开登录页</a>';
      }else{
        $('#traeQrStatus').textContent = '已打开登录页：扫码登录，页面跳到一个打不开的 127.0.0.1 地址后，复制地址栏的整段链接粘到下面。';
        /* 登录完成后弹窗就会被关掉，这时把光标送到输入框 */
        var watch = setInterval(function(){
          if(!w || w.closed){ clearInterval(watch); $('#traeQrUrl').focus(); }
        }, 1200);
      }
    })
    .catch(function(e){ $('#traeQrStatus').textContent = String(e.message || e); })
    .then(function(){ btn.disabled = false; btn.textContent = old; });
}

/** 把粘贴进来的授权链接交给后端换取令牌并绑定账号 */
function claimTrae(){
  var btn = $('#traeQrClaim');
  var url = $('#traeQrUrl').value.trim();
  if(!url || btn.disabled) return;
  $('#traeQrErr').textContent = '';
  btn.disabled = true; btn.textContent = '绑定中…';
  api('/trae/api/login/claim', { method:'POST', body: JSON.stringify({ url: url }) })
    .then(function(d){
      $('#traeQrStatus').textContent = '登录成功，已保存为「' + d.label + '」';
      $('#traeQrUrl').value = '';
      return load('trae');
    })
    .catch(function(e){ $('#traeQrErr').textContent = String(e.message || e); })
    .then(function(){ btn.disabled = false; btn.textContent = '绑定账号'; });
}

$('#traeQr').onclick = startTraeQr;

$('#traeQrClaim').onclick = claimTrae;

/* 粘上就直接绑定，省掉再点一次按钮 */
$('#traeQrUrl').addEventListener('paste', function(){
  setTimeout(function(){ if($('#traeQrUrl').value.trim()) claimTrae(); }, 0);
});

/* 回调页若与本控制台同源，子窗口会直接通知这里 */
window.addEventListener('message', function(e){
  if(e.origin !== location.origin) return;
  var d = e.data || {};
  if(d.type !== 'trae-login') return;
  if(d.ok){
    $('#traeQrStatus').textContent = '登录成功，已保存为「' + (d.label || '') + '」';
    load('trae');
  }else{
    $('#traeQrStatus').textContent = '登录未完成，请重试';
  }
});

/* ---------------- WorkBuddy 扫码登录 ---------------- */

var wbState = '', wbTimer = null;
function stopWbQr(){ if(wbTimer){ clearInterval(wbTimer); wbTimer = null; } }

$('#wbQr').onclick = function(){
  stopWbQr();
  var btn = $('#wbQr');
  btn.disabled = true; btn.textContent = '获取中…';
  showErr('wb', '');

  /* 先同步开一个空窗口：官方登录页禁止被内嵌，只能整页打开；
     又因为后面要等接口返回，异步里再开窗会被弹窗拦截 */
  var win = window.open('about:blank', 'wb-login', 'width=640,height=880');

  api('/wb/api/login/start', { method:'POST', body:'{}' })
    .then(function(d){
      wbState = d.state;
      var opened = false;
      if(win && !win.closed){
        try { win.location.href = d.authUrl; opened = true; } catch(e) { opened = false; }
      }
      if(opened){
        $('#wbQrStatus').textContent = '已在新窗口打开登录页，用微信扫码并确认，本页会自动保存账号。';
      }else{
        $('#wbQrStatus').innerHTML = '新窗口被拦截了：'
          + '<a href="' + esc(d.authUrl) + '" target="_blank" rel="noopener">点这里打开登录页</a>';
      }
      btn.textContent = '打开扫码登录页';
      btn.disabled = false;

      var n = 0;
      wbTimer = setInterval(function(){
        if(n++ > 150){
          stopWbQr();
          $('#wbQrStatus').textContent = '二维码已过期，请点「打开扫码登录页」重试';
          return;
        }
        api('/wb/api/login/poll?state=' + encodeURIComponent(wbState)).then(function(r){
          if(r.status === 'ok'){
            stopWbQr();
            if(win && !win.closed){ try { win.close(); } catch(e){} }
            $('#wbQrStatus').textContent = '登录成功，已保存为「' + r.label + '」';
            load('wb');
          }
        }).catch(function(e){
          stopWbQr();
          $('#wbQrStatus').textContent = String(e.message || e);
        });
      }, 2500);
    })
    .catch(function(e){
      if(win && !win.closed){ try { win.close(); } catch(err){} }
      showErr('wb', e);
      btn.textContent = '打开扫码登录页';
      btn.disabled = false;
    });
};

/* ---------------- Qoder 设备授权登录（国内版 / 国际版） ---------------- */

var qoderNonce = '', qoderTimer = null;
function stopQoderQr(){ if(qoderTimer){ clearInterval(qoderTimer); qoderTimer = null; } }

function bindQoderAdd(sel, region, regionName){
  var btn = $(sel);
  btn.onclick = function(){
    stopQoderQr();
    btn.disabled = true;
    var old = btn.textContent;
    btn.textContent = '获取中…';
    showErr('qoder', '');
    $('#qoderQrStatus').textContent = '正在向' + regionName + '申请设备授权…';

    /* 同步先开空窗口，避免接口返回后再开被拦截 */
    var win = window.open('about:blank', 'qoder-login', 'width=640,height=880');

    api('/qoder/api/login/start', { method:'POST', body: JSON.stringify({ region: region }) })
      .then(function(d){
        qoderNonce = d.nonce;
        var opened = false;
        if(win && !win.closed){
          try { win.location.href = d.authUrl; opened = true; } catch(e) { opened = false; }
        }
        if(opened){
          $('#qoderQrStatus').textContent = '已在新窗口打开' + regionName + '授权页，登录并确认后本页会自动保存账号。';
        }else{
          $('#qoderQrStatus').innerHTML = '新窗口被拦截了：'
            + '<a href="' + esc(d.authUrl) + '" target="_blank" rel="noopener">点这里打开' + regionName + '授权页</a>';
        }
        btn.textContent = old;
        btn.disabled = false;

        var n = 0;
        qoderTimer = setInterval(function(){
          if(n++ > 150){
            stopQoderQr();
            $('#qoderQrStatus').textContent = '授权超时，请重新点「添加' + regionName + '账号」';
            return;
          }
          api('/qoder/api/login/poll?nonce=' + encodeURIComponent(qoderNonce)).then(function(r){
            if(r.status === 'ok'){
              stopQoderQr();
              if(win && !win.closed){ try { win.close(); } catch(e){} }
              $('#qoderQrStatus').textContent = regionName + '登录成功，已保存为「' + r.label + '」';
              load('qoder');
            }
          }).catch(function(e){
            stopQoderQr();
            $('#qoderQrStatus').textContent = String(e.message || e);
          });
        }, 2500);
      })
      .catch(function(e){
        if(win && !win.closed){ try { win.close(); } catch(err){} }
        showErr('qoder', e);
        btn.textContent = old;
        btn.disabled = false;
      });
  };
}

bindQoderAdd('#qoderAddCn', 'cn', '国内版');
bindQoderAdd('#qoderAddIntl', 'intl', '国际版');

/* ---------------- MiniMax Code 设备码登录 ---------------- */

var minimaxNonce = '', minimaxTimer = null;
function stopMinimaxQr(){ if(minimaxTimer){ clearInterval(minimaxTimer); minimaxTimer = null; } }

function bindMinimaxAdd(sel, region, regionName){
  var btn = $(sel);
  btn.onclick = function(){
    stopMinimaxQr();
    btn.disabled = true;
    var old = btn.textContent;
    btn.textContent = '获取中…';
    showErr('minimax', '');
    $('#minimaxCodeBox').hidden = true;
    $('#minimaxQrStatus').textContent = '正在向' + regionName + '申请设备码…';

    var win = window.open('about:blank', 'minimax-login', 'width=640,height=880');

    api('/minimax/api/login/start', { method:'POST', body: JSON.stringify({ region: region }) })
      .then(function(d){
        minimaxNonce = d.nonce;
        $('#minimaxUserCode').textContent = d.userCode;
        $('#minimaxCodeBox').hidden = false;
        var opened = false;
        if(win && !win.closed){
          try { win.location.href = d.authUrl; opened = true; } catch(e) { opened = false; }
        }
        if(opened){
          $('#minimaxQrStatus').textContent = '已在新窗口打开' + regionName + '授权页，登录并确认后本页会自动保存账号。';
        }else{
          $('#minimaxQrStatus').innerHTML = '新窗口被拦截了：'
            + '<a href="' + esc(d.authUrl) + '" target="_blank" rel="noopener">点这里打开' + regionName + '授权页</a>';
        }
        btn.textContent = old;
        btn.disabled = false;

        var wait = Math.max(3, Number(d.interval) || 5) * 1000;
        var deadline = Date.now() + (Number(d.expiresIn) || 900) * 1000;
        minimaxTimer = setInterval(function(){
          if(Date.now() > deadline){
            stopMinimaxQr();
            $('#minimaxQrStatus').textContent = '设备码已过期，请重新点「添加' + regionName + '账号」';
            return;
          }
          api('/minimax/api/login/poll?nonce=' + encodeURIComponent(minimaxNonce)).then(function(r){
            if(r.status === 'pending') return;
            stopMinimaxQr();
            if(r.status === 'ok'){
              if(win && !win.closed){ try { win.close(); } catch(e){} }
              $('#minimaxCodeBox').hidden = true;
              $('#minimaxQrStatus').textContent = regionName + '登录成功，已保存为「' + r.label + '」';
              load('minimax');
            }else{
              $('#minimaxQrStatus').textContent = r.msg || '授权失败，请重试';
            }
          }).catch(function(e){
            stopMinimaxQr();
            $('#minimaxQrStatus').textContent = String(e.message || e);
          });
        }, wait);
      })
      .catch(function(e){
        if(win && !win.closed){ try { win.close(); } catch(err){} }
        showErr('minimax', e);
        $('#minimaxQrStatus').textContent = String(e.message || e);
        btn.textContent = old;
        btn.disabled = false;
      });
  };
}

bindMinimaxAdd('#minimaxAddCn', 'cn', '国内版');
bindMinimaxAdd('#minimaxAddIo', 'io', '国际版');

/* ---------------- 事件绑定 ---------------- */

$('#loginbtn').onclick = function(){ login($('#pwd').value); };
$('#pwd').onkeydown = function(e){ if(e.key === 'Enter') login($('#pwd').value); };

/* ---------------- 通知设置 ---------------- */
var nvProviders = [];
var nvCur = '';
var nvForm = {};

/* 把当前渠道表单里的值收进 nvForm，切换渠道 / 保存前调用 */
function nvFlush(){
  if(!nvCur) return;
  var p = nvProviders.find(function(x){ return x.key === nvCur; });
  if(!p) return;
  var f = nvForm[nvCur] = nvForm[nvCur] || {};
  f.enabled = $('#nvEnabled').checked;
  p.fields.forEach(function(fd){ f[fd.id] = $('#nv-f-' + fd.id).value.trim(); });
}

function nvHelperHtml(){
  return '<p class="nv-tip"><b>怎么拿</b>：本机终端跑下面两条，然后给机器人发条私聊消息，它会直接打印 OpenID。</p>'
    + '<div class="nv-os" id="qqHelperOs">'
    + '<button type="button" class="btn btn--secondary btn--sm on" data-os="win">Windows</button>'
    + '<button type="button" class="btn btn--secondary btn--sm" data-os="mac">macOS / Linux</button>'
    + '</div>'
    + '<div class="nv-cmd"><code id="qqHelperCmd">curl.exe -O {origin}/qq/openid-helper.mjs</code>'
    + '<button type="button" class="btn btn--secondary btn--sm" data-copy="qqHelperCmd">复制</button></div>'
    + '<div class="nv-cmd"><code id="qqHelperRun">node openid-helper.mjs AppID AppSecret</code>'
    + '<button type="button" class="btn btn--secondary btn--sm" data-copy="qqHelperRun">复制</button></div>'
    + '<p class="nv-tip" id="qqHelperNote">两条<b>分开执行</b>（PowerShell 5 不认 &amp;&amp;）。第二条里的 AppID / AppSecret 换成上面填的值；跑起来后 60 秒内给机器人发条私聊，终端会打印 <code>user_openid</code>。</p>';
}

/* 只渲染当前选中渠道的表单 */
/* 下拉选项里同步「已启用」标记 */
function nvSyncLabels(){
  var sel = $('#nvChannel');
  if(!sel) return;
  sel.querySelectorAll('option').forEach(function(o){
    var p = nvProviders.find(function(x){ return x.key === o.value; });
    var f = nvForm[o.value] || {};
    if(p) o.textContent = p.name + (f.enabled === false ? '' : ' · 已启用');
  });
}

/* 启用中的渠道必填项没填全就拦住保存，返回错误文案（空串 = 通过） */
function nvValidate(){
  nvFlush();
  var missing = [];
  nvProviders.forEach(function(p){
    var f = nvForm[p.key] || {};
    if(f.enabled !== true) return;
    var empty = p.fields.filter(function(fd){ return !fd.optional && !(f[fd.id] || '').trim(); });
    if(empty.length) missing.push(p.name + ' 的 ' + empty.map(function(fd){ return fd.label; }).join('、'));
  });
  return missing.length ? '还没填全：' + missing.join('；') + '。填全再保存，或取消启用。' : '';
}

function nvRenderChannel(){
  var p = nvProviders.find(function(x){ return x.key === nvCur; });
  if(!p) return;
  var f = nvForm[nvCur] = nvForm[nvCur] || {};
  $('#nvEnabled').checked = f.enabled !== false;
  $('#nvFields').innerHTML = p.fields.map(function(fd){
    return '<div class="nv-field">'
      + '<label for="nv-f-' + fd.id + '">' + esc(fd.label) + '</label>'
      + '<input id="nv-f-' + fd.id + '" placeholder="' + esc(fd.placeholder) + '" autocomplete="off" value="' + esc(f[fd.id] || '') + '">'
      + '</div>';
  }).join('');
  $('#nvTip').innerHTML = p.tip || '';
  $('#nvHelper').innerHTML = p.helper ? nvHelperHtml() : '';
  nvSyncLabels();
  if(window.nvAfterRender) window.nvAfterRender();
}

function nvRender(data){
  nvProviders = data.providers || [];
  nvForm = {};
  nvProviders.forEach(function(p){
    var f = nvForm[p.key] = { enabled: p.enabled !== false };
    p.fields.forEach(function(fd){ f[fd.id] = fd.value || ''; });
  });
  var sel = $('#nvChannel');
  sel.innerHTML = nvProviders.map(function(p){
    return '<option value="' + esc(p.key) + '">' + esc(p.name) + (p.enabled === false ? '' : ' · 已启用') + '</option>';
  }).join('');
  if(!nvCur || !nvProviders.some(function(p){ return p.key === nvCur; })) nvCur = nvProviders.length ? nvProviders[0].key : '';
  sel.value = nvCur;
  nvRenderChannel();
}

function nvOpen(){
  $('#nvModal').hidden = false;
  $('#nvMsg').textContent = '读取配置中…';
  api('/api/notify').then(function(c){
    nvRender(c);
    var fromEnvActive = c.fromEnv && c.providers.some(function(p){ return p.enabled; });
    $('#nvMsg').textContent = fromEnvActive
      ? '当前读的是环境变量，保存后会改存到数据文件。'
      : '每个渠道默认未启用：填全必填项，勾选「启用这个渠道」再保存。';
  }).catch(function(e){
    $('#nvMsg').textContent = String(e.message || e);
  });
}

function nvPayload(){
  nvFlush();
  var out = {};
  nvProviders.forEach(function(p){
    var f = nvForm[p.key] || {};
    var cfg = { enabled: f.enabled !== false };
    p.fields.forEach(function(fd){ cfg[fd.id] = f[fd.id] || ''; });
    out[p.key] = cfg;
  });
  return out;
}

function nvSave(){
  return api('/api/notify', { method:'POST', body: JSON.stringify(nvPayload()) });
}

function setOpen(){
  $('#setModal').hidden = false;
  $('#setMsg').textContent = '';
  $('#setFrom').textContent = '';
  api('/api/settings').then(function(s){
    var on = s.auto !== false;
    $('#setEnabled').checked = on;
    $('#setTime').value = s.time || '';
    $('#setTime').disabled = !on;
    $('#setTip').textContent = '到点自动把四个平台的全部账号签一遍，结果发到「通知设置」里配置的渠道。时区 ' + s.timezone + '，保存后立即生效，重启服务也不会丢。关掉开关后不再自动签到，顶栏「签到全部账号」仍可手动用。';
    $('#setFrom').textContent = !on
      ? '自动签到已关闭。'
      : (s.fromPage
        ? '当前以页面设置为准。'
        : (s.time
          ? '当前生效时间来自环境变量 CRON_SCHEDULE，保存后以页面设置为准。'
          : '当前由环境变量 CRON_SCHEDULE 控制（不是每天单次的形式），保存后以页面设置为准。'));
  }).catch(function(e){
    $('#setMsg').textContent = String(e.message || e);
  });
}

function setSave(){
  var on = $('#setEnabled').checked;
  var v = $('#setTime').value;
  if(on && !v){ $('#setMsg').textContent = '先选一个时间。'; return; }
  var b = $('#setSave');
  b.disabled = true;
  $('#setMsg').textContent = '保存中…';
  api('/api/settings', { method:'POST', body: JSON.stringify({ time: on ? v : '', auto: on }) })
    .then(function(d){
      $('#setMsg').textContent = d.auto
        ? '已保存：每天 ' + d.time + ' 自动签到（' + d.timezone + '）。'
        : '已保存：自动签到已关闭，定时任务不会再跑；想签就点顶栏「签到全部账号」。';
      $('#setFrom').textContent = '当前以页面设置为准。';
    })
    .catch(function(e){
      $('#setMsg').textContent = '保存失败：' + String(e.message || e);
    })
    .then(function(){ b.disabled = false; });
}

$('#runAll').onclick = runAll;

document.querySelectorAll('[data-run]').forEach(function(b){
  b.onclick = function(){ runOne(b.dataset.run); };
});
document.querySelectorAll('[data-refresh]').forEach(function(b){
  b.onclick = function(){ load(b.dataset.refresh); };
});

/* 页面挂着过夜也能自动翻篇：只在日期真的变了才重新拉列表 */
var dayMark = bjToday();
setInterval(function(){
  var d = bjToday();
  if(d !== dayMark){ dayMark = d; if(state.tok) loadAll(); }
}, 60000);

var saved = localStorage.getItem(PWD_KEY);
if(saved) login(saved);
</script>

  <!-- 通知设置 -->
  <div class="nv-mask" id="nvModal" role="dialog" aria-modal="true" aria-labelledby="nvTitle" hidden>
    <div class="nv-card">
      <div class="nv-head">
        <h3 id="nvTitle">签到结果通知</h3>
        <button type="button" class="btn btn--secondary nv-x" id="nvClose" aria-label="关闭通知设置">×</button>
      </div>
      <div class="nv-body">
        <div class="nv-field">
          <label for="nvChannel">通知渠道</label>
          <select id="nvChannel" autocomplete="off"></select>
        </div>
        <label class="nv-h"><input type="checkbox" id="nvEnabled"> 启用这个渠道</label>
        <div class="nv-grid" id="nvFields"></div>
        <p class="nv-tip" id="nvTip"></p>
        <div id="nvHelper"></div>
      </div>
      <div class="nv-foot">
        <span class="nv-msg" id="nvMsg"></span>
        <button type="button" class="btn btn--secondary" id="nvTest">发测试消息</button>
        <button type="button" class="btn btn--primary" id="nvSave">保存通知设置</button>
      </div>
    </div>
  </div>

  <!-- 自动签到 -->
  <div class="nv-mask" id="setModal" role="dialog" aria-modal="true" aria-labelledby="setTitle" hidden>
    <div class="nv-card">
      <div class="nv-head">
        <h3 id="setTitle">自动签到</h3>
        <button type="button" class="btn btn--secondary nv-x" id="setClose" aria-label="关闭自动签到设置">×</button>
      </div>
      <div class="nv-body">
        <label class="nv-h"><input type="checkbox" id="setEnabled"> 启用自动签到</label>
        <div class="nv-field">
          <label for="setTime">每天几点签到</label>
          <input type="time" id="setTime" autocomplete="off">
        </div>
        <p class="nv-tip" id="setFrom">当前生效时间来自环境变量 CRON_SCHEDULE，保存后以页面设置为准。</p>
        <p class="nv-tip" id="setTip">到点自动把四个平台的全部账号签一遍，结果发到「通知设置」里配置的渠道。保存后立即生效，重启服务也不会丢。</p>
      </div>
      <div class="nv-foot">
        <span class="nv-msg" id="setMsg"></span>
        <button type="button" class="btn btn--primary" id="setSave">保存</button>
      </div>
    </div>
  </div>
<script>
/* 通知弹窗的绑定放这里：它必须等上面的弹窗 DOM 解析完 */
(function(){
  var helperOs = (function(){
    var p = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
    return /mac|linux/i.test(p) ? 'mac' : 'win';
  })();

  window.renderHelperCmds = function(){
    var el = document.getElementById('qqHelperCmd');
    var run = document.getElementById('qqHelperRun');
    if(el) el.textContent = (helperOs === 'mac' ? 'curl' : 'curl.exe') + ' -O ' + location.origin + '/qq/openid-helper.mjs';
    if(run) run.textContent = 'node openid-helper.mjs AppID AppSecret';
    var box = document.getElementById('qqHelperOs');
    if(box) box.querySelectorAll('button').forEach(function(b){
      b.classList.toggle('on', b.dataset.os === helperOs);
    });
    var note = document.getElementById('qqHelperNote');
    if(note){
      note.innerHTML = helperOs === 'mac'
        ? '两条<b>依次执行</b>即可（macOS / Linux 上也可以直接用 <code>&amp;&amp;</code> 连起来）。第二条里的 AppID / AppSecret 换成上面填的值，跑起来后 60 秒内给机器人发条私聊。'
        : '两条<b>分开执行</b>（PowerShell 5 不认 <code>&amp;&amp;</code>）。第二条里的 AppID / AppSecret 换成上面填的值，跑起来后 60 秒内给机器人发条私聊。';
    }
  };

  /* 弹窗内容按选中的渠道动态渲染，每次渲染完重新绑一遍动态节点 */
  window.nvAfterRender = function(){
    window.renderHelperCmds();
    var osBox = document.getElementById('qqHelperOs');
    if(osBox) osBox.querySelectorAll('button').forEach(function(b){
      b.onclick = function(){ helperOs = b.dataset.os; window.renderHelperCmds(); };
    });
    document.querySelectorAll('#nvHelper [data-copy]').forEach(bindCopyBtn);
  };

  var chSel = document.getElementById('nvChannel');
  if(chSel) chSel.onchange = function(){ nvFlush(); nvCur = chSel.value; nvRenderChannel(); };

  var open = document.getElementById('notifyOpen');
  if(open) open.onclick = nvOpen;

  var setBtn = document.getElementById('scheduleOpen');
  if(setBtn) setBtn.onclick = setOpen;

  var setCloseBtn = document.getElementById('setClose');
  if(setCloseBtn) setCloseBtn.onclick = function(){ document.getElementById('setModal').hidden = true; };

  var setMask = document.getElementById('setModal');
  if(setMask) setMask.addEventListener('click', function(ev){ if(ev.target === this) this.hidden = true; });

  var setSaveBtn = document.getElementById('setSave');
  if(setSaveBtn) setSaveBtn.onclick = setSave;

  var setEnabledBox = document.getElementById('setEnabled');
  if(setEnabledBox) setEnabledBox.onchange = function(){
    document.getElementById('setTime').disabled = !this.checked;
  };

  var close = document.getElementById('nvClose');
  if(close) close.onclick = function(){ document.getElementById('nvModal').hidden = true; };

  var mask = document.getElementById('nvModal');
  if(mask) mask.addEventListener('click', function(ev){ if(ev.target === this) this.hidden = true; });

  document.addEventListener('keydown', function(ev){
    if(ev.key !== 'Escape') return;
    if(!document.getElementById('nvModal').hidden) document.getElementById('nvModal').hidden = true;
    if(!document.getElementById('setModal').hidden) document.getElementById('setModal').hidden = true;
  });

  function bindCopyBtn(b){
    b.onclick = function(){
      var el = document.getElementById(b.dataset.copy);
      if(!el) return;
      var txt = el.value || el.textContent || '';
      var done = function(){ b.textContent = '已复制'; setTimeout(function(){ b.textContent = '复制'; }, 1400); };
      if(navigator.clipboard && navigator.clipboard.writeText){
        navigator.clipboard.writeText(txt).then(done, function(){ b.textContent = '复制失败'; });
      } else {
        if(el.select) el.select();
        try { document.execCommand('copy'); done(); } catch(e){ b.textContent = '复制失败'; }
      }
    };
  }

  document.querySelectorAll('[data-copy]').forEach(bindCopyBtn);

  var saveBtn = document.getElementById('nvSave');
  if(saveBtn) saveBtn.onclick = function(){
    var block = nvValidate();
    if(block){ document.getElementById('nvMsg').textContent = block; return; }
    saveBtn.disabled = true;
    document.getElementById('nvMsg').textContent = '保存中…';
    nvSave().then(function(d){
      nvSyncLabels();
      document.getElementById('nvMsg').textContent = d.channels && d.channels.length
        ? '已保存，启用：' + d.channels.join(' / ')
        : '已保存，但还没有填完整启用的渠道';
    }).catch(function(e){
      document.getElementById('nvMsg').textContent = '保存失败：' + String(e.message || e);
    }).then(function(){ saveBtn.disabled = false; });
  };

  var testBtn = document.getElementById('nvTest');
  if(testBtn) testBtn.onclick = function(){
    var block = nvValidate();
    if(block){ document.getElementById('nvMsg').textContent = block; return; }
    testBtn.disabled = true;
    document.getElementById('nvMsg').textContent = '发送中…';
    nvSave()
      .then(function(){ return api('/api/notify/test', { method:'POST', body:'{}' }); })
      .then(function(d){
        document.getElementById('nvMsg').textContent = d.errors && d.errors.length
          ? '部分失败：' + d.errors.join('；')
          : '已发送到 ' + (d.channels || []).join(' / ');
      })
      .catch(function(e){
        document.getElementById('nvMsg').textContent = '发送失败：' + String(e.message || e);
      })
      .then(function(){ testBtn.disabled = false; });
  };
})();
</script>

</body>
</html>`;

export { BUILD, PAGE };
