import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import Layout from './components/Layout'
import { PageLoader } from './components/ui'
import { useAuth } from './lib/auth'
import ImportPage from './pages/Import'
import Login from './pages/Login'
import RecipeDetail from './pages/RecipeDetail'
import RecipeEdit from './pages/RecipeEdit'
import Recipes from './pages/Recipes'
import SettingsPage from './pages/Settings'
import Shopping from './pages/Shopping'
import Week from './pages/Week'

function Guard() {
  const { user, loading } = useAuth()
  const loc = useLocation()
  if (loading) return <PageLoader />
  if (!user) return <Navigate to="/connexion" replace state={{ from: loc.pathname + loc.search }} />
  return <Layout />
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/connexion" element={<Login />} />
        <Route element={<Guard />}>
          <Route index element={<Week />} />
          <Route path="recettes" element={<Recipes />} />
          <Route path="recettes/nouvelle" element={<RecipeEdit />} />
          <Route path="recettes/importer" element={<ImportPage />} />
          <Route path="recettes/:id" element={<RecipeDetail />} />
          <Route path="recettes/:id/modifier" element={<RecipeEdit />} />
          <Route path="courses" element={<Shopping />} />
          <Route path="reglages" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
