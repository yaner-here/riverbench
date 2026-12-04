// Stratified 85 canonical flops covering standard texture subsets (25 ⊂ 49 ⊂ 85)
export const CANONICAL_85_FLOPS: string[] = [
  // Subset 25 (0..24) - core benchmark textures
  'AsKd7c', 'AdQh5s', 'AcTc4d', 'Ks7d2c', 'Kh9s4h',
  'QsJs2s', 'Qd8c3h', 'Jc9d5s', 'JhJd3c', 'Ts7h3s',
  'Tc9c2d', '9s8d7c', '9h5s5c', '8d6c2h', '7s7h7d',
  '6h5d4c', '5s3h2d', 'AcKcQc', 'KdQcJd', 'AhJs6d',
  'Kc8s3d', 'Qh6d2c', 'Td6s4s', '8s8h3c', '4s4d2h',
  // Subset 49 (25..48) - medium stratified coverage
  'AsQh9c', 'AdJd8h', 'Ac6s2d', 'Ah4c4s', 'As2s2c',
  'KhQd7s', 'KsTs5c', 'Kc4d3h', 'Kd9d6d', 'QhTd6c',
  'Qs8h8d', 'Qc5s3c', 'Qd4h2s', 'JsTs8c', 'Jd7s2h',
  'Jh4c2d', 'Ts9d5c', 'Th6h3s', 'Tc2s2d', '9c7h4d',
  '9s3d2c', '8h7d6c', '7d5h3c', '6s6d4h',
  // Subset 85 (49..84) - complete canonical distribution
  'AsTd4h', 'Ad9c3s', 'Ac7h5c', 'Ah3d2s', 'AsKs8d',
  'KdJs4c', 'Ks9c6h', 'Kh6d2s', 'Kc5h5d', 'Kd3s3c',
  'QhJd7c', 'Qs9s4d', 'Qc7d3s', 'Qd2h2c', 'Js9h6c',
  'Jd8s5d', 'Jh6h4c', 'Jc3s3d', 'Ts8d6h', 'Th5c4d',
  'Tc4s3s', '9h8c3d', '9d6s4s', '9c4h2d', '8s6h5d',
  '8d5c3h', '8h2s2d', '7c6d4s', '7h5s2c', '7s4h3d',
  '6c5s2h', '6d3h2s', '5h4d3c', '5s5dKc', 'AcQc5h',
  'KcQc9s',
]
