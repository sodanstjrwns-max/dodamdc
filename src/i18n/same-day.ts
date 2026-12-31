// 당일 크라운·인레이 — 한국어 원문(data/same-day.ts)의 번역. 가격·소요 시간은 넣지 않는다.
import type { IntlLang } from './locales'
import type { QA } from './types'
type SameDay = {
  title: string; bannerText: string; imageAlt: string; text: string; more: string; how: string
  inHouse: string; steps: string[]; lab: string; labText: string
  why: string; reasons: string[]; equipment: string; devices: [string, string][]; credit: string; faq: QA; meta: string
}
export const SAME_DAY_INTL: Record<IntlLang, SameDay> = {
  en: {
    title: 'Same-day crowns & inlays', bannerText: 'Made in our clinic with CEREC Primemill', imageAlt: 'CEREC Primemill milling unit',
    text: 'At Seoul Dodam Dental Clinic in Hwaseo-dong, Suwon, crowns and inlays can be made in the clinic and bonded on the same day using the TRIOS 6 intraoral scanner, CEREC Primemill and CEREC SpeedFire. Whether same-day treatment is possible depends on the condition of the tooth, and when necessary the restoration is made at a dental laboratory.',
    more: 'See how it works', how: 'How do same-day crowns and inlays work?',
    inHouse: 'Made in the clinic on the same day', steps: ['Diagnosis', 'Tooth preparation', 'Scanning with TRIOS 6', 'Milling with CEREC Primemill', 'Heat treatment with CEREC SpeedFire, depending on the material', 'Bonding after checking the bite'],
    lab: 'Made at a dental laboratory', labText: 'The laboratory makes the restoration from a record of your tooth. A temporary crown is used if needed, and you come back to have the restoration fitted.',
    why: 'Advantages of same-day crowns and inlays', reasons: ['It can reduce the number of visits and the time spent with a temporary crown.', 'An intraoral scan is used instead of impression material.', 'Our team can check the fabrication process in the clinic.'],
    equipment: 'Equipment', devices: [['CEREC Primemill', 'A milling unit used to make crowns and inlays in the clinic.'], ['CEREC SpeedFire', 'A unit used for heat treatment of ceramic restorations made in the clinic.']], credit: 'Image provided by the manufacturer (Dentsply Sirona)',
    faq: { q: 'Can I have a crown or inlay done on the same day?', a: 'At Seoul Dodam Dental Clinic in Hwaseo-dong, Suwon, crowns and inlays can be made in the clinic and bonded on the same day. We use the TRIOS 6 intraoral scanner, CEREC Primemill and CEREC SpeedFire. Whether same-day treatment is possible depends on the condition of the tooth. If it is not, the restoration is made at a dental laboratory and bonded at another visit.' },
    meta: ' Same-day crowns and inlays with CEREC may be possible.',
  },
  ja: {
    title: '当日クラウン・インレー', bannerText: 'CEREC Primemillで院内製作', imageAlt: 'ミリング装置 CEREC Primemill',
    text: '水原・華西洞のソウルドダム歯科医院では、TRIOS 6 口腔内スキャナー、CEREC Primemill、CEREC SpeedFireを使用し、院内でクラウンとインレーを製作して当日に接着する治療が可能です。歯の状態によって当日に進められるかどうかは異なり、必要な場合は歯科技工所で製作します。',
    more: '進め方を見る', how: '当日クラウン・インレーはどのように進めますか？',
    inHouse: '院内での当日製作', steps: ['診断', '歯の形成', 'TRIOS 6でスキャン', 'CEREC Primemillで加工', '材料に応じてCEREC SpeedFireで熱処理', '噛み合わせを確認して接着'],
    lab: '歯科技工所での製作', labText: '歯の形を記録し、歯科技工所で製作します。必要に応じて仮歯を使用し、再度ご来院いただいて装着します。',
    why: '当日クラウン・インレー治療の良い点', reasons: ['通院回数と仮歯を使う期間を減らすことができます。', '印象材の代わりに口腔内スキャンを使用します。', '院内で製作過程を確認できます。'],
    equipment: '使用する装置', devices: [['CEREC Primemill', '院内でクラウンとインレーを加工するミリング装置です。'], ['CEREC SpeedFire', '院内で製作したセラミック修復物を熱処理する装置です。']], credit: 'メーカー提供画像（Dentsply Sirona）',
    faq: { q: 'クラウンやインレーを当日に入れることはできますか？', a: '水原・華西洞のソウルドダム歯科医院では、院内でクラウンとインレーを製作し、当日に接着することができます。TRIOS 6 口腔内スキャナー、CEREC Primemill、CEREC SpeedFireを使用し、歯の状態によって当日に進められるかどうかは異なります。当日の治療が難しい場合は、歯科技工所で製作した後、再度ご来院いただいて接着します。' },
    meta: 'CERECによる当日クラウン・インレーにも対応しています。',
  },
  zh: {
    title: '当日牙冠与嵌体', bannerText: '使用CEREC Primemill在院内制作', imageAlt: 'CEREC Primemill 切削设备',
    text: '位于水原华西洞的Seoul Dodam Dental Clinic可使用TRIOS 6口内扫描仪、CEREC Primemill和CEREC SpeedFire，在院内制作牙冠和嵌体并于当日粘接。能否当日完成取决于牙齿状况，必要时由牙科技工所制作。',
    more: '查看治疗流程', how: '当日牙冠与嵌体如何进行？',
    inHouse: '院内当日制作', steps: ['诊断', '牙体预备', '使用TRIOS 6扫描', '使用CEREC Primemill加工', '根据材料使用CEREC SpeedFire热处理', '确认咬合后粘接'],
    lab: '技工所制作', labText: '记录牙齿形态后由牙科技工所制作。必要时使用临时牙，制作完成后再次来院安装。',
    why: '当日牙冠与嵌体治疗的优点', reasons: ['可以减少就诊次数和使用临时牙的时间。', '以口内扫描代替印模材料。', '可以在院内确认制作过程。'],
    equipment: '使用设备', devices: [['CEREC Primemill', '在院内加工牙冠和嵌体的切削设备。'], ['CEREC SpeedFire', '对院内制作的陶瓷修复体进行热处理的设备。']], credit: '图片由制造商提供（Dentsply Sirona）',
    faq: { q: '牙冠或嵌体可以当天完成吗？', a: '位于水原华西洞的Seoul Dodam Dental Clinic可以在院内制作牙冠和嵌体，并于当日粘接。我们使用TRIOS 6口内扫描仪、CEREC Primemill和CEREC SpeedFire，能否当日进行取决于牙齿状况。如果当日难以完成，则由牙科技工所制作后再次来院粘接。' },
    meta: '可提供使用CEREC的当日牙冠与嵌体治疗。',
  },
}
