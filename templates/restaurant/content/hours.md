---
week:
  mo:
    closed: true
  tu:
    closed: false
    from1: '11:30'
    to1: '14:00'
    from2: '17:30'
    to2: '22:00'
  we:
    closed: false
    from1: '11:30'
    to1: '14:00'
    from2: '17:30'
    to2: '22:00'
  th:
    closed: false
    from1: '11:30'
    to1: '14:00'
    from2: '17:30'
    to2: '22:00'
  fr:
    closed: false
    from1: '11:30'
    to1: '14:00'
    from2: '17:30'
    to2: '22:00'
  sa:
    closed: false
    from1: '11:30'
    to1: '22:00'
  su:
    closed: false
    from1: '11:30'
    to1: '15:00'
exceptions: []
holidayNoticeDays: 14
holidays: sunday
$changes:
  - from: 2026-11-01
    until: 2027-03-31
    yearly: true
    name: Winter hours
    set:
      week:
        mo:
          closed: true
        tu:
          closed: false
          from1: '11:30'
          to1: '14:00'
          from2: '17:30'
          to2: '21:30'
        we:
          closed: false
          from1: '11:30'
          to1: '14:00'
          from2: '17:30'
          to2: '21:30'
        th:
          closed: false
          from1: '11:30'
          to1: '14:00'
          from2: '17:30'
          to2: '21:30'
        fr:
          closed: false
          from1: '11:30'
          to1: '14:00'
          from2: '17:30'
          to2: '21:30'
        sa:
          closed: false
          from1: '11:30'
          to1: '21:30'
        su:
          closed: false
          from1: '11:30'
          to1: '15:00'
  - from: 2027-08-02
    until: 2027-08-15
    name: Summer holiday
    set: { closed: true }
---
