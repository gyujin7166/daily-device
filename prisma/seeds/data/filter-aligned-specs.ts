/**
 * Supplemental products share one specification template per category, while
 * their filter options rotate from product to product. These rules rewrite the
 * template lines that a product's filter options decide, so that, for example,
 * a webcam with the 4K option never says "Full HD".
 */

export type ProductSpecProfile = {
  dimensions: string[];
  technicalSpecs: string[];
  compatibility: string[];
  inTheBox: string[];
  support: string[];
};

type HasOption = (option: string) => boolean;

/** Replaces the template line `from`; throws if the template no longer has it. */
const replaceLine = (lines: string[], from: string, to: string | string[]) => {
  const index = lines.indexOf(from);

  if (index === -1) {
    throw new Error(`Specification line not found: ${from}`);
  }

  return [
    ...lines.slice(0, index),
    ...(Array.isArray(to) ? to : [to]),
    ...lines.slice(index + 1),
  ];
};

/** Returns the value of the first option the product has. */
const pick = <T>(has: HasOption, values: Record<string, T>) =>
  Object.entries(values).find(([option]) => has(option))?.[1];

const STREAMING_CONNECTIONS = ['usb-c', 'hdmi', 'xlr'];

const streamingConnectionsByType: Record<string, string[]> = {
  'capture-card': ['hdmi', 'usb-c'],
  'stream-deck': ['usb-c'],
  'audio-interface': ['xlr', 'usb-c'],
  'mic-arm': [],
};

const EARPHONE_CONNECTIONS = ['bluetooth', 'wireless'];

/**
 * Fixes filter options that the rotation gives in combinations a product cannot
 * have: every mouse connects wirelessly, every earphone connects by wireless
 * Bluetooth, and the connection of streaming gear follows from its type.
 */
export const alignFilterOptions = (
  categoryName: string,
  options: string[],
): string[] => {
  if (categoryName === 'earphones') {
    return [
      ...options.filter((option) => !EARPHONE_CONNECTIONS.includes(option)),
      ...EARPHONE_CONNECTIONS,
    ];
  }

  if (
    categoryName === 'mice' &&
    !options.includes('wireless') &&
    (options.includes('bluetooth') || options.includes('usb-receiver'))
  ) {
    return [...options, 'wireless'];
  }

  if (categoryName === 'streaming-gear') {
    const connections = pick(
      (option) => options.includes(option),
      streamingConnectionsByType,
    );

    if (connections) {
      return [
        ...options.filter((option) => !STREAMING_CONNECTIONS.includes(option)),
        ...connections,
      ];
    }
  }

  return options;
};

const specAligners: Partial<
  Record<
    string,
    (profile: ProductSpecProfile, has: HasOption) => ProductSpecProfile
  >
> = {
  mice: (profile, has) => {
    if (has('bluetooth')) {
      return {
        ...profile,
        technicalSpecs: replaceLine(
          profile.technicalSpecs,
          '무선 연결 지원',
          'Bluetooth 무선 연결',
        ),
      };
    }

    if (has('usb-receiver')) {
      return {
        ...profile,
        technicalSpecs: replaceLine(
          profile.technicalSpecs,
          '무선 연결 지원',
          'USB 수신기 무선 연결',
        ),
        inTheBox: replaceLine(profile.inTheBox, '무선 마우스', [
          '무선 마우스',
          'USB 수신기',
        ]),
      };
    }

    return profile;
  },

  headsets: (profile, has) => {
    const connection = pick(has, {
      wired: ['3.5mm 유선 연결', '3.5mm 오디오 단자 기기', '3.5mm 연결 케이블'],
      usb: ['USB 유선 연결', 'USB 오디오 지원 기기', 'USB 케이블'],
      wireless: [
        '무선 연결과 충전식 배터리',
        '무선 연결 지원 기기',
        '충전 케이블',
      ],
    });

    if (!connection) {
      return profile;
    }

    const [spec, compatibility, cable] = connection;

    return {
      ...profile,
      technicalSpecs: replaceLine(
        profile.technicalSpecs,
        '유선 또는 무선 연결 지원',
        spec,
      ),
      compatibility: replaceLine(
        profile.compatibility,
        'USB 오디오 지원 기기',
        compatibility,
      ),
      inTheBox: replaceLine(profile.inTheBox, '충전 또는 연결 케이블', cable),
    };
  },

  microphones: (profile, has) => {
    const connection = pick(has, {
      usb: {
        spec: 'USB 연결',
        label: 'USB',
        compatibility: profile.compatibility,
        cables: ['USB 케이블'],
      },
      xlr: {
        spec: 'XLR 연결(오디오 인터페이스 필요)',
        label: 'XLR',
        compatibility: ['XLR 입력 오디오 인터페이스', '믹서'],
        cables: ['XLR 케이블'],
      },
      wireless: {
        spec: '무선 송수신기 연결',
        label: '무선',
        compatibility: ['USB-C 지원 기기', '3.5mm 오디오 입력 카메라'],
        cables: ['무선 수신기', '충전 케이블'],
      },
    });
    const form = pick(has, {
      desktop: {
        spec: '방송과 회의에 모두 사용할 수 있는 데스크형 구성',
        name: '데스크 마이크',
        accessory: '데스크 스탠드',
      },
      studio: {
        spec: '보컬과 방송 녹음에 적합한 스튜디오형 구성',
        name: '스튜디오 마이크',
        accessory: '쇼크 마운트',
      },
      lavalier: {
        spec: '옷깃에 고정하는 핀마이크 구성',
        name: '핀마이크',
        accessory: '옷깃 클립',
      },
    });

    if (!connection || !form) {
      return profile;
    }

    return {
      ...profile,
      technicalSpecs: replaceLine(
        replaceLine(profile.technicalSpecs, 'USB 연결', connection.spec),
        '방송과 회의에 모두 사용할 수 있는 데스크형 구성',
        form.spec,
      ),
      compatibility: connection.compatibility,
      inTheBox: [
        `${connection.label} ${form.name}`,
        form.accessory,
        ...connection.cables,
      ],
    };
  },

  webcams: (profile, has) => {
    const resolution = pick(has, { '2k': '2K', '4k': '4K' });

    return resolution
      ? {
          ...profile,
          technicalSpecs: replaceLine(
            profile.technicalSpecs,
            'Full HD 영상 촬영',
            `${resolution} 영상 촬영`,
          ),
        }
      : profile;
  },

  'streaming-gear': (profile, has) => {
    if (has('stream-deck')) {
      return {
        ...profile,
        technicalSpecs: replaceLine(
          profile.technicalSpecs,
          'USB 연결',
          'USB-C 연결',
        ),
        inTheBox: ['스트림 덱 본체', 'USB-C 케이블', '간단 사용 설명서'],
      };
    }

    if (has('capture-card')) {
      return {
        ...profile,
        technicalSpecs: [
          '게임기와 카메라 영상 캡처',
          'HDMI 입력, USB-C 출력',
          '녹화와 송출 소프트웨어 지원',
          '방송 장비와 함께 쓰기 좋은 컴팩트 설계',
        ],
        compatibility: [
          'Windows 10 이상',
          'macOS 12 이상',
          'HDMI 출력 게임기와 카메라',
        ],
        inTheBox: ['캡처 카드 본체', 'USB-C 케이블', 'HDMI 케이블'],
      };
    }

    if (has('audio-interface')) {
      return {
        ...profile,
        technicalSpecs: [
          '마이크와 악기 입력 처리',
          'XLR 입력, USB-C 연결',
          '입력별 게인 조절',
          '방송 장비와 함께 쓰기 좋은 컴팩트 설계',
        ],
        compatibility: [
          'Windows 10 이상',
          'macOS 12 이상',
          'XLR 마이크와 주요 방송 소프트웨어',
        ],
        inTheBox: [
          '오디오 인터페이스 본체',
          'USB-C 케이블',
          '간단 사용 설명서',
        ],
      };
    }

    if (has('mic-arm')) {
      return {
        ...profile,
        dimensions: ['길이: 820mm', '무게: 1.1kg'],
        technicalSpecs: [
          '마이크 높이와 각도 조절',
          '책상 클램프 고정',
          '케이블 정리 홈',
          '방송 책상에 맞춘 회전 구조',
        ],
        compatibility: ['표준 마이크 나사 규격', '두께 60mm 이하 책상'],
        inTheBox: ['마이크 암', '책상 클램프', '나사 어댑터'],
        support: ['기본 보증 1년', '조립 가이드 제공'],
      };
    }

    return profile;
  },

  cables: (profile, has) => {
    const length = pick(has, {
      'under-1m': '길이: 0.8m',
      '1-2m': '길이: 1.5m',
      'over-2m': '길이: 2.5m',
    });
    const type = pick(has, {
      'usb-c': {
        spec: '데이터 전송과 충전 지원',
        use: '휴대용 충전기와 노트북 연결에 적합',
        compatibility: ['USB-C 지원 기기'],
      },
      hdmi: {
        spec: '4K 영상과 오디오 전송 지원',
        use: '노트북과 모니터 연결에 적합',
        compatibility: ['HDMI 지원 기기'],
      },
      audio: {
        spec: '3.5mm 아날로그 오디오 전송',
        use: '스피커와 헤드폰 연결에 적합',
        compatibility: ['3.5mm 오디오 단자 기기'],
      },
      'cable-management': {
        spec: '여러 케이블을 묶어 정리',
        use: '책상 아래와 모니터 뒤 정리에 적합',
        compatibility: ['데스크 환경'],
      },
    });

    if (!length || !type) {
      return profile;
    }

    const isOrganizer = has('cable-management');
    let technicalSpecs = replaceLine(
      replaceLine(profile.technicalSpecs, '데이터 전송과 충전 지원', type.spec),
      '휴대용 충전기와 노트북 연결에 적합',
      type.use,
    );
    let dimensions = replaceLine(profile.dimensions, '길이: 1.5m', length);

    if (isOrganizer) {
      technicalSpecs = replaceLine(
        technicalSpecs,
        '꼬임을 줄인 외피',
        '재사용 가능한 벨크로 구조',
      );
      dimensions = replaceLine(dimensions, '두께: 4.2mm', '너비: 20mm');
    }

    return {
      ...profile,
      dimensions,
      technicalSpecs,
      compatibility: type.compatibility,
      inTheBox: isOrganizer
        ? ['정리 액세서리 본품', '고정 클립']
        : profile.inTheBox,
    };
  },

  'computer-speakers': (profile, has) => {
    const channel = pick(has, {
      '2-channel': { spec: '데스크용 스테레오 출력', item: '스피커 2개' },
      '2-1-channel': {
        spec: '서브우퍼를 더한 2.1채널 출력',
        item: '스피커 2개와 서브우퍼',
      },
      soundbar: {
        spec: '모니터 아래 두는 사운드바 일체형 출력',
        item: '사운드바',
      },
    });
    const connection = pick(has, {
      usb: { spec: 'USB 연결', compatibility: 'USB 오디오 출력' },
      bluetooth: {
        spec: 'Bluetooth 연결',
        compatibility: 'Bluetooth 지원 기기',
      },
      '3-5mm': { spec: '3.5mm 연결', compatibility: '3.5mm 오디오 출력' },
    });

    if (!channel || !connection) {
      return profile;
    }

    const inTheBox = replaceLine(
      profile.inTheBox,
      '컴퓨터 스피커 세트',
      channel.item,
    );

    return {
      ...profile,
      dimensions: has('soundbar')
        ? ['높이: 68mm', '너비: 480mm', '깊이: 82mm']
        : profile.dimensions,
      technicalSpecs: replaceLine(
        replaceLine(
          profile.technicalSpecs,
          '데스크용 스테레오 출력',
          channel.spec,
        ),
        'PC와 노트북에 적합한 연결 방식',
        connection.spec,
      ),
      compatibility: replaceLine(
        profile.compatibility,
        '3.5mm 또는 USB 오디오 출력',
        connection.compatibility,
      ),
      inTheBox: has('bluetooth')
        ? inTheBox.filter((item) => item !== '연결 케이블')
        : inTheBox,
    };
  },

  'security-cameras': (profile, has) => {
    const location = pick(has, {
      outdoor: ['실외 설치용 방수 설계', '외벽 설치용 마운트'],
      doorway: ['현관 방문자 확인 지원', '현관문 옆 벽면 설치'],
    });

    if (!location) {
      return profile;
    }

    const [spec, mount] = location;

    return {
      ...profile,
      technicalSpecs: replaceLine(
        replaceLine(profile.technicalSpecs, '실내 모니터링 지원', spec),
        '벽면 또는 선반 설치 가능',
        mount,
      ),
    };
  },
};

/** The category template with the lines the product's filter options decide. */
export const alignSpecProfile = (
  categoryName: string,
  profile: ProductSpecProfile,
  filterOptions: string[],
): ProductSpecProfile =>
  specAligners[categoryName]?.(profile, (option) =>
    filterOptions.includes(option),
  ) ?? profile;
