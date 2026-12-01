import { ImageResponse } from 'next/og';

export const size = {
  width: 180,
  height: 180,
};
export const contentType = 'image/png';

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#171719',
          border: '6px solid #2e2e32',
          borderRadius: 40,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
          }}
        >
          <div
            style={{
              width: 20,
              height: 52,
              borderRadius: 10,
              backgroundColor: '#F06848',
            }}
          />
          <div
            style={{
              width: 20,
              height: 96,
              borderRadius: 10,
              backgroundColor: '#F06848',
            }}
          />
          <div
            style={{
              width: 20,
              height: 44,
              borderRadius: 10,
              backgroundColor: '#F06848',
            }}
          />
        </div>
      </div>
    ),
    { ...size },
  );
}
