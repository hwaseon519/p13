/**
 * 2차 R2-5 (FR-253, FR-255): 카카오맵 JavaScript SDK를 한 번만 불러온다.
 * - 키(VITE_KAKAO_MAP_KEY)가 없으면 바로 실패해 화면이 대체 안내를 보인다.
 * - autoload=false로 넣고 kakao.maps.load 콜백에서 끝낸다. 10초 안에 안 되면 실패.
 * - 도메인 미등록(401)·한도 초과(429)는 스크립트 오류나 시간 초과로 드러나므로 같은 실패로 다룬다.
 */
declare global {
  interface Window {
    kakao?: any;
  }
}

let loading: Promise<any> | null = null;

export function kakaoMapKey(): string {
  return (import.meta.env.VITE_KAKAO_MAP_KEY ?? '').trim();
}

export function loadKakaoMaps(timeoutMs = 10_000): Promise<any> {
  const key = kakaoMapKey();
  if (!key) return Promise.reject(new Error('NO_KEY'));
  if (window.kakao?.maps?.LatLng) return Promise.resolve(window.kakao);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const timer = setTimeout(() => fail(new Error('TIMEOUT')), timeoutMs);
    function fail(e: Error) {
      clearTimeout(timer);
      loading = null; // 다음에 다시 시도할 수 있게
      reject(e);
    }
    const s = document.createElement('script');
    s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&autoload=false`;
    s.async = true;
    s.dataset.kakaoSdk = '1';
    s.onerror = () => fail(new Error('LOAD_ERROR'));
    s.onload = () => {
      if (!window.kakao?.maps?.load) return fail(new Error('LOAD_ERROR'));
      window.kakao.maps.load(() => {
        clearTimeout(timer);
        resolve(window.kakao);
      });
    };
    document.head.appendChild(s);
  });
  return loading;
}

/** 테스트용 */
export function resetKakaoLoader() {
  loading = null;
}
