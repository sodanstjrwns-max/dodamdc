// 당일 크라운·인레이 공통 문구 (2026-12-30 한휘림 원장 요청 원문). 모든 페이지·스키마·llms·AI 상담이 이 파일만 읽는다.
// 원장 지시: 가격과 소요 시간은 넣지 않는다. 브릿지·틀니·임플란트에는 당일 안내를 넣지 않는다.
import type { FAQ, Step } from './treatments-types'

export const SAME_DAY_PATH = '/treatments/prosthodontics#same-day'
export const SAME_DAY_COLUMN = '/column/same-day-crown-inlay-benefits'
/** 당일 안내를 붙이는 진료(이 밖의 진료 페이지에는 넣지 않는다) */
export const SAME_DAY_TREATMENTS = ['restorative', 'prosthodontics', 'vpt-crown']

export const sameDayText = '수원 화서동 서울도담치과의원에서는 TRIOS 6 구강스캐너, CEREC Primemill(프라임밀), CEREC SpeedFire(스피드파이어)를 이용해 원내에서 크라운과 인레이를 제작하고 당일에 접착하는 치료가 가능합니다. 치아 상태에 따라 당일 진행 여부가 달라질 수 있으며, 필요한 경우 기공소에서 제작합니다.'

export const sameDayFaq: FAQ = {
  q: '크라운이나 인레이를 당일에 할 수 있나요?',
  a: '수원 화서동 서울도담치과의원에서는 원내에서 크라운과 인레이를 제작해 당일에 접착할 수 있습니다. TRIOS 6 구강스캐너, CEREC Primemill(프라임밀), CEREC SpeedFire(스피드파이어)를 사용하며, 치아 상태에 따라 당일 진행 여부가 달라질 수 있습니다. 당일 진행이 어려운 경우에는 기공소에서 제작한 뒤 다시 내원하여 접착합니다.',
}

export const sameDaySteps: Step[] = [
  { title: '진단', desc: '치아 상태를 확인하고 크라운 또는 인레이 치료와 제작 방법을 설명드립니다.' },
  { title: '치아 삭제', desc: '크라운이나 인레이가 들어갈 수 있도록 치아를 다듬습니다.' },
  { title: 'TRIOS 6 스캔', desc: '구강스캐너로 치아를 스캔하고, 그 자료를 바탕으로 보철물을 설계합니다.' },
  { title: 'CEREC Primemill(프라임밀) 가공', desc: '원내에서 크라운이나 인레이를 가공합니다.' },
  { title: 'CEREC SpeedFire(스피드파이어) 열처리', desc: '재료에 따라 세라믹 보철물을 열처리합니다.' },
  { title: '교합 확인 후 접착', desc: '보철물이 치아에 맞는지, 위아래 치아가 잘 맞물리는지 확인한 뒤 접착합니다.' },
]
export const labText = '치아 형태를 기록해 기공소에서 보철물을 제작합니다. 제작하는 동안 필요한 경우 임시치아를 사용하고, 제작이 끝나면 다시 내원해 장착합니다.'

export const sameDayReasons = [
  { t: '내원 횟수를 줄일 수 있습니다', d: '당일 제작이 가능한 경우에는 치아를 다듬은 날 접착까지 진행할 수 있습니다.' },
  { t: '임시치아 사용 기간을 줄일 수 있습니다', d: '당일에 접착하면 임시치아를 사용하는 기간을 줄이거나 임시치아 없이 진행할 수 있습니다.' },
  { t: '인상재 대신 구강 스캔을 사용합니다', d: 'TRIOS 6 구강스캐너로 치아와 잇몸을 스캔하고, 스캔 화면으로 치아의 형태를 함께 확인할 수 있습니다.' },
  { t: '원내에서 제작 과정을 확인합니다', d: '의료진이 같은 날 제작 과정을 확인하고, 완성된 보철물이 치아와 잘 맞는지 살핀 뒤 접착할 수 있습니다.' },
]

export const MAKER_CREDIT = '제조사 제공 이미지 (Dentsply Sirona)'
/** 장비 안내(/floor-guide)와 상세 구역이 함께 쓰는 제작 장비 */
export const cerecEquipment = [
  { img: 'dodam-cerec-primemill-v1', name: 'CEREC Primemill(프라임밀)', cat: '제작', d: '원내에서 크라운과 인레이를 가공하는 밀링 장비입니다.', credit: MAKER_CREDIT, link: SAME_DAY_PATH },
  { img: 'dodam-cerec-speedfire-v1', name: 'CEREC SpeedFire(스피드파이어)', cat: '제작', d: '원내에서 제작한 세라믹 보철물을 열처리하는 장비입니다.', credit: MAKER_CREDIT, link: SAME_DAY_PATH },
]
export const sameDayDevices = ['TRIOS 6 구강스캐너', ...cerecEquipment.map((e) => e.name)]
