import { startApp } from './ui/app';
import { store } from './core/store';

// 先启动界面(种子 8 块荒料同步可用),IndexedDB 数据异步载入后自动刷新
startApp();
void store.init();
