import { useNavigate } from 'react-router';
import { CameraCapture } from '../../ui/CameraCapture';
import { useFlow } from '../FlowProvider';
import { startEmbedding } from '../lib/hairClassifier';
import { normalizeSelfie } from '../lib/image';
import { uuid } from '../lib/storage';

/** 1/6 셀카 촬영 (Figma 459:1008) */
export function CameraStep() {
  const { dispatch, status } = useFlow();
  const navigate = useNavigate();
  return (
    <CameraCapture
      facing="user"
      frame={{ width: 258, height: 329 }}
      guide={'영역 안에 얼굴을 맞추고\n촬영 버튼을 눌러 주세요.'}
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
