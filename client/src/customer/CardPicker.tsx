import { useNavigate, useSearchParams } from 'react-router';
import { useFlow } from '../flow/FlowProvider';
import { AppScreen, Button, ScreenTitle } from '../ui';
import { draftCards } from './cards';
import { hairSummary } from './labels';
import { PlainHeader, RequestCardRow } from './parts';

/** 디자이너 구하기 - 카드 바꾸기 (Figma 535:3567). 이 탭에서 만든 시안 중에서 고른다 */
export function CardPicker() {
  const { state, promptVersion } = useFlow();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const cards = draftCards(state, promptVersion);
  const selected = params.get('card') ?? cards.find((c) => c.current)?.generationId;
  if (!cards.length) {
    return (
      <AppScreen header={<PlainHeader />} bottom={<Button onClick={() => navigate('/start')}>AI 시안 만들러 가기 →</Button>}>
        <ScreenTitle title={'선택할 AI 시안이\n아직 없어요.'} sub="먼저 AI 시안을 만든 뒤 디자이너에게 요청할 카드를 골라 주세요." />
      </AppScreen>
    );
  }
  return (
    <AppScreen header={<PlainHeader />}>
      <ScreenTitle title="카드 바꾸기" sub="요청하고 싶은 AI 시안을 골라보세요." />
      <div className="card-list">
        {cards.map((c) => (
          <RequestCardRow
            key={c.generationId}
            image={c.image}
            styleTag={c.card.styleTag}
            summary={hairSummary(c.card.profile)}
            selected={c.generationId === selected}
            onClick={() => navigate(`/designer-request?card=${c.generationId}`, { replace: true })}
          />
        ))}
      </div>
    </AppScreen>
  );
}
