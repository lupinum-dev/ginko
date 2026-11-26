---
week:
  mo:
    closed: false
    from1: '07:30'
    to1: '19:00'
  tu:
    closed: false
    from1: '07:30'
    to1: '19:00'
  we:
    closed: false
    from1: '07:30'
    to1: '19:00'
  th:
    closed: false
    from1: '07:30'
    to1: '19:00'
  fr:
    closed: false
    from1: '07:30'
    to1: '15:00'
  sa:
    closed: true
  su:
    closed: true
exceptions: []
holidayNoticeDays: 14
holidays: closed
$changes:
  - from: 2027-01-22
    until: 2027-01-22
    name: Team training
    set: { closed: true }
  - from: 2027-07-01
    until: 2027-08-31
    yearly: true
    name: Summer hours
    set:
      week:
        mo:
          closed: false
          from1: '07:30'
          to1: '18:00'
        tu:
          closed: false
          from1: '07:30'
          to1: '18:00'
        we:
          closed: false
          from1: '07:30'
          to1: '18:00'
        th:
          closed: false
          from1: '07:30'
          to1: '18:00'
        fr:
          closed: false
          from1: '07:30'
          to1: '12:00'
        sa:
          closed: true
        su:
          closed: true
  - from: 2027-07-12
    until: 2027-07-25
    name: Practice holiday
    set: { closed: true }
---
