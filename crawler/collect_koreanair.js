// 대한항공 기종별 좌석 배치도 수집 스크립트 (Airport Ready - 초기 좌석정보 구축)
//
// 사용법
// 1. 브라우저로 https://www.koreanair.com/contents/plan-your-travel/in-flight-experience/fleet 접속
// 2. 개발자 도구(F12) > Console 에 이 파일 내용을 붙여넣고 실행
// 3. 완료되면 결과 JSON이 클립보드에 복사됨 → data/koreanair/ 에 저장 후 build_seats.py 실행
//
// 각 좌석 배치도 페이지가 화면을 그릴 때 쓰는 seat-map.model.json 을 읽어
// 좌석 배치도 대체 텍스트(seatImageHiddenTextList)와 좌석 크기 정보를 모은다.
// robots.txt 상 수집 금지 경로가 아니며, 요청 사이에 지연을 두어 서버 부하를 줄인다.
(async () => {
  const base = '/content/koreanair/global/ko/plan-your-travel/in-flight-experience';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const getJson = (path) => fetch(path).then((r) => r.json());
  const items = (model) => model[':items'].root[':items'].responsivegrid[':items'];

  // 기종 목록 페이지에서 기종 그룹(대표 배치)을 찾는다
  const fleet = JSON.stringify(await getJson(`${base}/fleet.model.json`));
  const groups = [...new Set(fleet.match(/\/fleet\/[a-z0-9-]+\/[a-z0-9-]+\/seat-map/g) || [])]
    .map((p) => p.replace('/fleet/', '').replace('/seat-map', ''));

  // 기종 그룹마다 탭에 있는 다른 좌석 배치 버전을 모은다
  const variants = new Set();
  for (const g of groups) {
    const tabs = items(await getJson(`${base}/fleet/${g}/seat-map.model.json`)).antb?.mainTabLinkList || [];
    tabs.forEach((t) => variants.add(t.linkUrl.replace(`${base}/fleet/`, '').replace('/seat-map', '')));
    await sleep(800);
  }

  const layouts = [];
  for (const v of variants) {
    const it = items(await getJson(`${base}/fleet/${v}/seat-map.model.json`));
    const asma = it.asma || {};
    const tab = (it.antb?.mainTabLinkList || []).find((t) => t.currentMainTab);
    const sizes = {};
    [1, 2, 3, 4].forEach((i) => {
      if (asma[`seatSizeDetailClass${i}`]) sizes[asma[`seatSizeDetailClass${i}`]] = asma[`seatSizeDetail${i}`];
    });
    layouts.push({
      variant: v,
      title: (tab?.tabText || '').trim(),
      images: [asma.pcFloorImagePath1, asma.pcFloorImagePath2].filter(Boolean),
      sizes,
      text: (asma.seatImageHiddenTextList || []).map((s) => s.trim().replace(/^"|"$/g, '')),
    });
    console.log(`수집: ${v}`);
    await sleep(800);
  }

  const result = {
    source: location.origin + '/contents/plan-your-travel/in-flight-experience/fleet',
    collected_at: new Date().toISOString().slice(0, 10),
    image_base: location.origin,
    layouts,
  };
  copy(JSON.stringify(result, null, 1));
  console.log(`완료: ${layouts.length}개 배치. 결과가 클립보드에 복사되었습니다.`);
})();
