import React from 'react';
import { Platform, ScrollView, type ScrollViewProps } from 'react-native';

// Android flashes a scrollbar even while an overview is being prepared.
// Leave the native indicator enabled after the first drag. Keeping this
// state in the scroll container avoids rebuilding the rows on that drag.
export const OverviewScrollView = React.forwardRef<ScrollView, ScrollViewProps>(
  function OverviewScrollView({ onScrollBeginDrag, showsVerticalScrollIndicator, ...props }, ref) {
    const [dragged, setDragged] = React.useState(false);
    const waiting = Platform.OS === 'android' && !dragged && showsVerticalScrollIndicator !== false;
    return (
      <ScrollView
        {...props}
        ref={ref}
        showsVerticalScrollIndicator={waiting ? false : showsVerticalScrollIndicator ?? true}
        onScrollBeginDrag={waiting ? (event) => {
          setDragged(true);
          onScrollBeginDrag?.(event);
        } : onScrollBeginDrag}
      />
    );
  }
);

export function renderOverviewScroll(props: ScrollViewProps) {
  return <OverviewScrollView {...props} />;
}
