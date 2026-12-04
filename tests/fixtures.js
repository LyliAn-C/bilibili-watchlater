export function record(index, overrides = {}) {
  return {
    index,
    bvid: `BV${String(index + 1).padStart(10, '0')}`,
    is_pgc: false,
    arc_info: {
      aid: 100 + index,
      cid: 200 + index,
      state: 0,
      title: `测试视频 ${index + 1}`,
      owner: { mid: 1000 + index % 3, name: index % 3 === 2 ? '其他作者' : '同名作者' },
      pubdate: 1_700_000_000 + index,
      add_at: 1_800_000_000 - index,
      pic: 'https://i0.hdslb.com/bfs/archive/test.jpg',
      pages: [{ page: 1, cid: 200 + index, duration: 100 + index }],
    },
    ...overrides,
  };
}

export function pagedFixture(items, onPage = (page) => page) {
  return async (path) => {
    if (path.includes('/history/')) return { list: [] };
    const { searchParams } = new URL(path, 'https://api.bilibili.com');
    const pn = Number(searchParams.get('pn'));
    const size = Number(searchParams.get('ps'));
    return onPage({ count: items.length, has_more: pn * size < items.length,
      list: items.slice((pn - 1) * size, pn * size) }, pn);
  };
}
