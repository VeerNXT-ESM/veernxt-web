import { useParams, useLocation, Navigate } from 'react-router-dom';

const ExamSyllabus = () => {
  const { examId } = useParams();
  const location = useLocation();

  // Redirect legacy /exam/:examId to modern Learning Center exam hub
  if (examId) {
    return <Navigate to={`/learning-center?exam=${encodeURIComponent(examId)}`} replace state={location.state} />;
  }
  return <Navigate to="/learning-center" replace />;
};

export default ExamSyllabus;
