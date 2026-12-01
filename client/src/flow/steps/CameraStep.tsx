import { useNavigate } from 'react-router';
import { CameraCapture } from '../../ui/CameraCapture';
import { useFlow } from '../FlowProvider';
import { startEmbedding } from '../lib/hairClassifier';
import { normalizeSelfie } from '../lib/image';
import { uuid } from '../lib/storage';

/** 셀카 촬영 틀 안에 겹쳐 보여 주는 얼굴·어깨 가이드선 (머리 전체와 어깨가 여유 있게 들어가도록) */
function SelfieGuideOverlay() {
  return (
    <svg className="camera__silhouette" viewBox="0 0 312 394" fill="none" aria-hidden="true">
      {/* 머리·얼굴 영역 */}
      <ellipse cx="156" cy="176" rx="76" ry="96" stroke="rgba(255,255,255,0.45)" strokeWidth="1.5" strokeDasharray="6 6" />
      {/* 어깨선 */}
      <path d="M46 394 C58 332 104 304 156 304 C208 304 254 332 266 394" stroke="rgba(255,255,255,0.38)" strokeWidth="1.5" strokeDasharray="6 6" />
    </svg>
  );
}

/** 1/6 셀카 촬영 (Figma 459:1008) */
export function CameraStep() {
  const { dispatch, status } = useFlow();
  const navigate = useNavigate();
  return (
    <CameraCapture
      facing="user"
      frame={{ width: 312, height: 394 }}
      guide={'가이드선 안에 얼굴과 머리를 맞추고\n촬영 버튼을 눌러 주세요.'}
      overlay={<SelfieGuideOverlay />}
      tips={
        <ul className="camera__tips">
          <li>정면을 바라봐주세요.</li>
          <li>이마, 귀, 머리 전체가 보이게 해주세요.</li>
          <li>밝은 곳에서 촬영해주세요.</li>
          <li>모자, 마스크, 필터가 없어야 해요.</li>
        </ul>
      }
      process={normalizeSelfie}
      onDone={(selfie, { source, original }) => {
        const selfieId = uuid();
        dispatch({ type: 'setSelfie', selfie, selfieId, selfieSource: source });
        // 모발 분류기가 켜져 있으면 원본으로 전처리를 미리 시작한다 (분석 화면에서 기다리는 시간을 줄인다)
        if (status?.hairClassifier) void startEmbedding(selfieId, original, status.hairClassifier.embedModel);
        navigate('/start', { replace: true });
      }}
      onBack={() => navigate('/start')}
    />
  );
}
