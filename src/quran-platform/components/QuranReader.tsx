import React from 'react';
import { QuranPageViewer } from './QuranPageViewer';

const QuranReader: React.FC = () => {
  return (
    <div className="w-full h-full overflow-hidden relative">
      <QuranPageViewer />
    </div>
  );
};

export default QuranReader;
