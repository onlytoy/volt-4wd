# 电光四驱局域网版

在同一个局域网中打开服务首页，用支持 WebGL 2 的浏览器进入车库。手机推荐横屏。普通 HTTP 可用摇杆和双键，体感需要 HTTPS 和浏览器授权。

## 添加到桌面

打开车库右上角的设置，点击「添加到桌面」。浏览器支持安装时会显示系统提示，否则会提供对应设备的操作说明。iPhone 在 Safari 分享菜单选择「添加到主屏幕」，若有「作为网页 App 打开」请开启。Android Chrome 在更多菜单选择「添加到主屏幕」或「创建快捷方式」。局域网 HTTP 地址可能只支持浏览器快捷方式，启动时需要能访问 NAS。

## 开一场比赛

1. 每位玩家在车库选车、选涂装，点击「多人联机」。
2. 房主创建房间，发送邀请链接或四位房号。其余玩家填入房号加入。昵称可以留空。
3. 房主可以切换九条赛道和正逆向。修改赛道后其他玩家需重新准备。
4. 至少两人，最多六人。全员准备后由房主开赛，空位由 AI 补齐。所有浏览器完成赛道加载后统一倒数。
5. 手机默认自动加速，左手摇杆转向，右手按住漂移，上滑喷氮气。电脑用 W 加速，A/D 转向，空格漂移，Shift 喷氮气。
6. 三圈后按实际用时减漂移抵时排名。首位真人冲线后，其他车手最多还有 45 秒。全场最长 20 分钟。结算后点击「返回房间」重新准备。

联机仅开放漂移竞速。原来的三种单人玩法仍从「开始比赛」进入。局内菜单不会暂停对局。开菜单或超过 1.2 秒未收到输入时，服务器自动加速并持续漂移。短暂掉线时原页面会尝试重连，刷新或关闭页面无法找回座位。全部离线超过 20 秒后回收比赛。房间、昵称和成绩不写入服务端数据库，重启会中止比赛。

## 联机状态和验证

打开「设置 → 联机网络状态」即可在计时器下查看 FPS、往返延迟和到包抖动。抖动是实际到包间隔与服务器物理步差值的平滑估计。帧率低时可优先降低画质。

浏览器立即发送按键变化，摇杆连续变化按时间合并。服务器按序处理操作，并随状态包返回已处理的序号。自车从服务器确认的位置重演尚未确认的输入，显示时平滑纠偏。其他车辆按服务器时间插值，缓冲根据抖动在 55 至 110 毫秒之间调整。比赛结算、碰撞和计分由各房间独立的服务端线程处理。

新版客户端使用二进制状态包，旧页面仍能通过原来的 JSON 协议加入，刷新后切换新版。更新页面时请先退出对局。

本地构建后执行 `node test/weak-link.mjs`，通过 127.0.0.1 的 18441 端口测试直连，18442 端口测试弱网。弱网代理只影响测试用 WebSocket，双向基础延迟各 40 毫秒，单向随机浮动 15 毫秒，约 1% 的数据块额外延迟 80 毫秒以模拟 TCP 重传和队列等待。此模拟不修改操作系统的网络配置。用 `node test/measure-link.mjs http://127.0.0.1:18441` 测量实时流量和响应，仅在服务空闲时使用。该脚本创建一个临时双人房间，约 30 秒后自动退出。

## 本地开发

使用 Node.js 24。在仓库根目录执行以下命令。

```sh
npm ci --ignore-scripts
npm run build
npm test
node checks.mjs
npm start
```

访问 http://127.0.0.1:18440/ 。修改前端后重新构建并重启进程。构建使用合成配乐和原有 MIT 许可，不覆盖官方页面。多人入口只加入 dist/lan.html。单独打开 HTML 文件无法连接服务器。

## Docker Compose

部署目录应包含 compose.yaml 和 app 子目录。在仓库根目录生成一个新发布目录。

```sh
mkdir -p .local/versions
release=$(mktemp -d "$PWD/.local/versions/release.XXXXXX")
mkdir -p "$release"/app/src "$release"/app/node_modules "$release"/app/dist
cp compose.yaml "$release/"
cp -R server package.json package-lock.json LICENSE "$release"/app/
cp -R node_modules/ws "$release"/app/node_modules/
cp src/math.js src/paint.js src/routes.js src/race.js src/net-state.js "$release"/app/src/
cp dist/lan.html "$release"/app/dist/
echo "$release"
```

把发布目录内容放在 NAS 的独立项目目录。默认仅监听回环地址，需在 Compose 目录的 .env 写入 BIND_IP 等于 NAS 的内网 IPv4 地址。运行以下命令。

```sh
docker compose config -q
docker compose up -d --wait
docker compose ps
```

访问同一端口的 /health 查看房间总数和对局数。更新前确认无人对局，将当前应用和校验清单归档到本地项目的 .local/versions/，在本地核对完整性。飞牛仅保留当前运行文件。如需回退，从本地回传已验证的发布包，替换运行文件并重启。首次安装可用 docker compose down 停止并移除本项目容器及网络，保留发布文件。

服务器用同一端口提供网页与 /ws 连接。每秒 120 步物理计算，每秒 20 次广播。默认最多 12 个房间、同时两场比赛。无账号和公网访问控制，适用于可信局域网。反代时需保留 Host 并启用 WebSocket 升级。
