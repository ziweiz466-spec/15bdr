/**
 * 全 31 名角色磁带卡元数据（MyGO / 结束乐队 / HTT / GBC / Ave Mujica / NPC 路人）
 */

export interface MemberCassetteMeta {
  en: string;
  vertical: string;
  sub: string;
  bandCode: string;
  serial: string;
}

const MEMBER_META_MAP: Readonly<Record<string, MemberCassetteMeta>> = {
  member_anon: { en: 'ANON CHIHAYA', vertical: 'ANON // MYGO', sub: 'GUITAR // T-01', bandCode: 'MYGO', serial: 'MY-01' },
  member_tomori: { en: 'TOMORI TAKAMATSU', vertical: 'TOMORI // MYGO', sub: 'VOCAL // T-02', bandCode: 'MYGO', serial: 'MY-02' },
  member_soyo: { en: 'SOYO NAGASAKI', vertical: 'SOYO // MYGO', sub: 'BASS // T-03', bandCode: 'MYGO', serial: 'MY-03' },
  member_taki: { en: 'TAKI SHIINA', vertical: 'TAKI // MYGO', sub: 'DRUMS // T-04', bandCode: 'MYGO', serial: 'MY-04' },
  member_rana: { en: 'RAANA KANAME', vertical: 'RAANA // MYGO', sub: 'LEAD // T-05', bandCode: 'MYGO', serial: 'MY-05' },

  member_bocchi: { en: 'HITORI GOTOH', vertical: 'BOCCHI // KSK', sub: 'LEAD // K-01', bandCode: 'KESSOKU', serial: 'KS-01' },
  member_kita: { en: 'IKUYO KITA', vertical: 'KITA // KSK', sub: 'VOCAL // K-02', bandCode: 'KESSOKU', serial: 'KS-02' },
  member_nijika: { en: 'NIJIKA IJICHI', vertical: 'NIJIKA // KSK', sub: 'DRUMS // K-03', bandCode: 'KESSOKU', serial: 'KS-03' },
  member_ryo: { en: 'RYO YAMADA', vertical: 'RYO // KSK', sub: 'BASS // K-04', bandCode: 'KESSOKU', serial: 'KS-04' },
  member_kikuri: { en: 'KIKURI HIROI', vertical: 'KIKURI // SICK', sub: 'BASS // K-05', bandCode: 'KESSOKU', serial: 'KS-05' },

  member_yui: { en: 'YUI HIRASAWA', vertical: 'YUI // HTT', sub: 'VOCAL // H-01', bandCode: 'HTT', serial: 'HT-01' },
  member_mugi: { en: 'TSUMUGI KOTOBUKI', vertical: 'MUGI // HTT', sub: 'KEYS // H-02', bandCode: 'HTT', serial: 'HT-02' },
  member_mio: { en: 'MIO AKIYAMA', vertical: 'MIO // HTT', sub: 'BASS // H-03', bandCode: 'HTT', serial: 'HT-03' },
  member_ritsu: { en: 'RITSU TAINAKA', vertical: 'RITSU // HTT', sub: 'DRUMS // H-04', bandCode: 'HTT', serial: 'HT-04' },
  member_azusa: { en: 'AZUSA NAKANO', vertical: 'AZUSA // HTT', sub: 'GUITAR // H-05', bandCode: 'HTT', serial: 'HT-05' },

  member_nina: { en: 'NINA ISERI', vertical: 'NINA // GBC', sub: 'VOCAL // G-01', bandCode: 'TOGETOGE', serial: 'GB-01' },
  member_momoka: { en: 'MOMOKA KAWARAGI', vertical: 'MOMOKA // GBC', sub: 'GUITAR // G-02', bandCode: 'TOGETOGE', serial: 'GB-02' },
  member_subaru: { en: 'SUBARU AWA', vertical: 'SUBARU // GBC', sub: 'DRUMS // G-03', bandCode: 'TOGETOGE', serial: 'GB-03' },
  member_tomo: { en: 'TOMO EBIZUKA', vertical: 'TOMO // GBC', sub: 'KEYS // G-04', bandCode: 'TOGETOGE', serial: 'GB-04' },
  member_rupa: { en: 'RUPA', vertical: 'RUPA // GBC', sub: 'BASS // G-05', bandCode: 'TOGETOGE', serial: 'GB-05' },

  member_sakiko: { en: 'SAKIKO TOGAWA', vertical: 'OBLIVIONIS // AVE', sub: 'KEYS // A-01', bandCode: 'AVEMUJICA', serial: 'AM-01' },
  member_mutsumi: { en: 'MUTSUMI WAKABA', vertical: 'MORTIS // AVE', sub: 'GUITAR // A-02', bandCode: 'AVEMUJICA', serial: 'AM-02' },
  member_uika: { en: 'UIKA MISUMI', vertical: 'DOLORIS // AVE', sub: 'VOCAL // A-03', bandCode: 'AVEMUJICA', serial: 'AM-03' },
  member_umiri: { en: 'UMIRI YAHATA', vertical: 'TIMORIS // AVE', sub: 'BASS // A-04', bandCode: 'AVEMUJICA', serial: 'AM-04' },
  member_nyamu: { en: 'NYAMU YUTENJI', vertical: 'AMORIS // AVE', sub: 'DRUMS // A-05', bandCode: 'AVEMUJICA', serial: 'AM-05' },

  npc_no_pick_bass: { en: 'NO-PICK BASSIST', vertical: 'BASS // NPC', sub: 'SUPPORT // N-01', bandCode: 'STAFF', serial: 'NP-01' },
  npc_c_chord_newbie: { en: 'C-CHORD ROOKIE', vertical: 'ROOKIE // NPC', sub: 'GUITAR // N-02', bandCode: 'STAFF', serial: 'NP-02' },
  npc_parttime_lighting: { en: 'STAGE LIGHTING', vertical: 'LIGHT // NPC', sub: 'CREW // N-03', bandCode: 'STAFF', serial: 'NP-03' },
  npc_thermos_drummer: { en: 'TEA DRUMMER', vertical: 'DRUM // NPC', sub: 'CREW // N-04', bandCode: 'STAFF', serial: 'NP-04' },
  npc_gear_photographer: { en: 'BURST CAMERA', vertical: 'PHOTO // NPC', sub: 'PRESS // N-05', bandCode: 'STAFF', serial: 'NP-05' },
  npc_ac_roadie: { en: 'STAGE ROADIE', vertical: 'ROADIE // NPC', sub: 'CREW // N-06', bandCode: 'STAFF', serial: 'NP-06' },
};

export function getMemberCassetteMeta(memberDefId: string, fallbackName?: string): MemberCassetteMeta {
  const hit = MEMBER_META_MAP[memberDefId];
  if (hit) return hit;
  const tag = (fallbackName ?? memberDefId).slice(0, 8).toUpperCase();
  return {
    en: tag,
    vertical: `${tag} // LIVE`,
    sub: 'MEMBER // LIVE',
    bandCode: 'LIVE',
    serial: 'LV-00',
  };
}
